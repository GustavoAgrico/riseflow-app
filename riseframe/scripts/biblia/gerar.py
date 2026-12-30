"""Gera a biblioteca de cenas bíblicas do B-roll com um modelo aberto (Z-Image-Turbo, Apache 2.0), na CPU.
   python gerar.py <pasta do modelo> <saída> [ids separados por vírgula] [largura] [altura]
   Continua de onde parou: a imagem que já existe não é refeita."""
import sys, os, re, time, torch, gc
from pathlib import Path
model, out = sys.argv[1], Path(sys.argv[2]); only = set(sys.argv[3].split(',')) if len(sys.argv) > 3 and sys.argv[3] else None
W, H = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (576, 1024)
out.mkdir(parents=True, exist_ok=True)
SCENES = [l.split('|', 1) for l in (Path(__file__).parent / 'cenas.txt').read_text().splitlines() if '|' in l and not l.startswith('#')]
JESUS = 'Jesus (a man of about 33, olive skin, shoulder-length dark brown hair, beard, simple cream linen tunic)'
MODERN = {'s-biblia', 's-oracao', 's-louvor', 's-igreja', 's-choro', 's-perdao', 's-solidao', 's-esperanca', 's-luz', 's-medo', 's-criacao', 's-ceu', 's-cruz',
    'eden-0', 'eden-1', 'eden-2', 'eden-3', 'eden-4'}
# cenas de lugar: falar em pele, rosto ou "pessoa principal" faz o modelo pôr gente na frente da paisagem
# outra semente quando a primeira saiu com defeito (faixas brancas, por exemplo)
RETRY = {'bate-seba-3': 1, 'paulo-silas-0': 1, 'tentacao-3': 2, 'eden-3': 1, 'gideao-0': 1, 'jaco-2': 1, 's-criacao': 1, 'paixao-2': 1, 's-lava-pes': 2, 'exodo-5': 1, 'aguas-1': 1, 'aguas-2': 2, 'samaritano-1': 1, 'fluxo-1': 5, 'natal-5': 1, 'sansao-0': 1, 'ester-4': 1, 'adultera-0': 1, 'prodigo-5': 1, 'paixao-7': 1, 'ressurreicao-2': 2}
PLACE = set('tentacao-2 moises-bebe-0 eden-0 eden-1 eden-2 eden-3 eden-4 fornalha-1 exodo-0 exodo-2 exodo-4 exodo-5 babel-0 noe-1 elias-2 elias-5 salomao-2 mandamentos-2 jerico-0 jerico-1 gideao-3 jonas-2 fornalha-0 natal-3 natal-5 jaco-1 paixao-6 paixao-8 s-criacao s-ceu s-cruz s-igreja s-luz s-biblia noe-2 exodo-6 jerico-2 adultera-2 paulo-silas-2 isaque-4'.split())
def prompt(i, t):
    if i in PLACE:
        era = '' if i in MODERN else ' Ancient Israel, biblical times.'
        return f'{t.strip()}.{era} Photorealistic still frame from a big-budget live-action film, natural cinematic light, rich real textures, subtle film grain, muted earthy colors, vertical composition.'
    if 'shoulder-length' not in t: t = re.sub(r'\bJesus\b', JESUS, t, count=1)
    # o modelo não entende "sem X" (citar já faz aparecer): só se descreve o que está na cena
    era = '' if i in MODERN else ' Ancient Israel in biblical times, Middle Eastern faces with olive skin, hand-woven pullover tunics and wrapped robes of rough linen and wool.'
    if i not in MODERN and re.search(r'\b(king|queen|princess|pharaoh|nobleman)\b', t): era = ' Ancient biblical times, Middle Eastern faces with olive skin, richly embroidered royal robes, golden jewelry.'
    if i not in MODERN and re.search(r'soldier|army|armies|warrior|battle|guards|armor|chariot', t): era += ' Soldiers wear leather and bronze scale armor.'
    who = 'One single person, completely alone in an empty place, wide empty background.' if i in SOLO else ''
    return f'{t.strip()}.{era} {who} Photorealistic still frame from a big-budget live-action film, real skin texture, natural cinematic light, 35mm lens, shallow depth of field, subtle film grain, muted earthy colors. Main subject centered.'
SOLO = set('caim-1 caim-3 isaque-3 jaco-1 jose-5 exodo-0 mandamentos-0 mandamentos-1 gideao-0 gideao-1 sansao-0 sansao-3 davi-ungido-1 saul-caverna-1 saul-caverna-4 bate-seba-0 bate-seba-3 salomao-0 elias-0 elias-3 elias-4 jo-2 leoes-0 leoes-1 natal-0 tentacao-0 prodigo-2 prodigo-3 paixao-1 paixao-4 ressurreicao-4 pedro-2 ester-2 saulo-1 s-jesus s-oracao s-deserto s-choro s-solidao s-esperanca s-medo s-maria'.split())

FIRST = 'golias saul-caverna leoes davi-ungido paixao ressurreicao s- prodigo aguas tempestade exodo jose jo noe elias pedro samaritano fluxo lazaro eden isaque sansao fornalha jonas ester natal adultera zaqueu paes samaritana gideao'.split()
rank = lambda i: next((k for k, f in enumerate(FIRST) if i.startswith(f)), 99)
SCENES.sort(key=lambda x: rank(x[0]))
todo = [(i, prompt(i, t)) for i, t in SCENES if (not only or i in only) and not (out / f'{i}.png').exists()]
print(len(todo), 'cenas', flush=True)
emb_file = out / 'emb.pt'; emb = torch.load(emb_file) if emb_file.exists() else {}
need = [(i, p) for i, p in todo if p not in emb]
from diffusers import ZImagePipeline
if need:
    pipe = ZImagePipeline.from_pretrained(model, transformer=None, vae=None, torch_dtype=torch.bfloat16, low_cpu_mem_usage=True)
    with torch.inference_mode():
        for i, p in need: emb[p] = pipe.encode_prompt(p, device='cpu', do_classifier_free_guidance=False)[0][0].clone()
    torch.save(emb, emb_file); del pipe; gc.collect(); print('textos ok', flush=True)
pipe = ZImagePipeline.from_pretrained(model, text_encoder=None, tokenizer=None, torch_dtype=torch.bfloat16, low_cpu_mem_usage=True)
pipe.set_progress_bar_config(disable=True)
if os.environ.get('MEDIR'):
    d0 = pipe.vae.decode
    def dec(*a, **k):
        t = time.time(); r = d0(*a, **k); print('  vae', round(time.time() - t, 1), flush=True); return r
    pipe.vae.decode = dec; f0 = pipe.transformer.forward
    def fw(*a, **k):
        t = time.time(); r = f0(*a, **k); print('  passo', round(time.time() - t, 1), flush=True); return r
    pipe.transformer.forward = fw
for i, p in todo:
    t = time.time(); seed = sum(ord(c) * (k + 7) for k, c in enumerate(i)) + 1000 * RETRY.get(i, 0)
    with torch.inference_mode():
        im = pipe(prompt=None, prompt_embeds=[emb[p]], height=H, width=W, num_inference_steps=int(os.environ.get('PASSOS', 9)), guidance_scale=0.0, generator=torch.Generator('cpu').manual_seed(seed)).images[0]
    im.save(out / f'{i}.tmp.png'); os.replace(out / f'{i}.tmp.png', out / f'{i}.png'); print(i, round(time.time() - t, 1), 's', flush=True)
