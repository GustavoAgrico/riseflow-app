// Agente de Qualificação e Follow-up — roteiros por nicho local.
//
// Cada roteiro diz O QUE o lead precisa responder para virar "qualificado" (critérios),
// COMO reconhecer a resposta numa mensagem (padrões, sem IA paga: custo zero por lead),
// e o que mandar quando ele some (follow-ups) ou esfriou há semanas (reativação).
//
// Critério: { key, label, question, re, weight, required }
//   re       → regex sobre o texto SEM acento e minúsculo; o trecho casado vira a resposta.
//   required → sem ele o lead não é qualificado, mesmo com nota alta.
// Nota do lead = soma dos pesos respondidos (0–100) + bônus de intenção (detector do Piloto).

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// Padrões comuns a todo nicho local.
const WHEN = /\b(hoje|amanha|depois de amanha|essa semana|esta semana|semana que vem|proxima semana|esse mes|este mes|mes que vem|proximo mes|urgente|o quanto antes|o mais rapido|segunda|terca|quarta|quinta|sexta|sabado|domingo|de manha|pela manha|a tarde|de tarde|a noite|de noite|\d{1,2} ?h(oras|rs)?\b|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}|dia \d{1,2})\b/
const WHERE = /\b(moro|fico|estou|trabalho|sou) (no|na|em|de|do|da|perto)\b|\bbairro\b|\bperto (de|do|da|daqui)\b|\bregiao\b|\bzona (norte|sul|leste|oeste)\b|\bcentro\b|\bvila \w+|\bjardim \w+|\bparque \w+/
const PAY = /\b(cartao|credito|debito|pix|boleto|parcel\w*|a vista|convenio|plano de saude|unimed|amil|bradesco saude|sulamerica|financiamento|financiar|fgts|entrada de|ate r?\$ ?\d+|r\$ ?\d+[\d.,]*|\d+[.,]?\d* ?(mil|reais|k)\b|orcamento de)\b/
const REFUSAL = /\b(engano|numero errado|nao sou (eu|essa pessoa)|ja (comprei|contratei|resolvi|fechei|marquei|agendei) (com|em|no|na) outr\w*|nao tenho (mais )?interesse|nao quero mais|pode tirar meu numero|para de me mandar)\b/

const C = (key, label, question, re, weight, required = false) => ({ key, label, question, re, weight, required })

const DEFAULT_FOLLOWUPS = [
  { after_hours: 24, text: 'Oi {nome}! Passando para saber se ficou alguma dúvida. {pergunta}' },
  { after_hours: 48, text: '{nome}, conseguiu ver? Posso reservar um horário para você ainda esta semana. {pergunta}' },
  { after_hours: 96, text: 'Oi {nome}, vou encerrar seu atendimento por aqui para não te incomodar. Se ainda tiver interesse, é só responder esta mensagem que eu te ajudo 🙂' },
]
const DEFAULT_REENGAGE = 'Oi {nome}, tudo bem? Aqui é da {empresa}. Faz um tempo que conversamos{sobre_interesse}. Ainda faz sentido para você? Esta semana temos horários disponíveis.'

const P = (id, name, emoji, keywords, criteria, extra = {}) => ({
  id, name, emoji, keywords, criteria,
  followups: extra.followups || DEFAULT_FOLLOWUPS,
  reengage: extra.reengage || DEFAULT_REENGAGE,
  disqualify: extra.disqualify || null,
})

const PLAYBOOKS = [
  P('padrao', 'Padrão (serviços locais)', '🎯', [], [
    C('interesse', 'O que procura', 'Me conta: o que você está procurando exatamente?', /\b(quero|queria|gostaria( de)?|preciso|procuro|estou procurando|tenho interesse (em|no|na)|interesse (em|no|na)|sobre (o|a)) [a-z]{3,}( [a-z]{2,}){0,3}/, 40, true),
    C('prazo', 'Para quando', 'Para quando você precisa?', WHEN, 30, true),
    C('regiao', 'Região', 'Você é de qual bairro/cidade?', WHERE, 15),
    C('pagamento', 'Orçamento / pagamento', 'Tem uma faixa de valor ou forma de pagamento em mente?', PAY, 15),
  ]),
  P('clinica', 'Clínica / Odontologia', '🦷', ['clinic', 'odonto', 'dent', 'medic', 'saude', 'fisio', 'psico', 'nutri', 'consultorio'], [
    C('procedimento', 'Procedimento', 'Qual tratamento você procura? (ex.: limpeza, clareamento, implante, aparelho)', /\b(limpeza|clareamento|implante\w*|aparelho|ortodont\w*|canal|extracao|extrair|siso|protese|dentadura|lente\w* de contato dental|lentes|faceta\w*|restaura\w*|obtura\w*|dor de dente|dente quebrado|gengiva|avaliacao|consulta|check-?up|botox|harmoniza\w*|bruxismo|placa)\b/, 40, true),
    C('prazo', 'Quando quer vir', 'Qual o melhor dia e período para você vir? (manhã, tarde ou noite)', WHEN, 30, true),
    C('pagamento', 'Convênio / pagamento', 'Vai ser particular ou por convênio?', PAY, 15),
    C('regiao', 'Região', 'Você mora perto da clínica? Qual bairro?', WHERE, 15),
  ]),
  P('estetica', 'Estética / Salão / Spa', '💅', ['estetic', 'salao', 'beleza', 'spa', 'barbear', 'cabel', 'unha', 'depila', 'harmoniz'], [
    C('servico', 'Serviço', 'Qual serviço você quer fazer?', /\b(limpeza de pele|depila\w*|laser|massagem|drenagem|botox|preenchimento|harmoniza\w*|sobrancelha\w*|design de sobrancelha|cilios|extensao de cilios|unha\w*|manicure|pedicure|corte|escova|progressiva|coloracao|luzes|mechas|hidratacao|peeling|microagulhamento|criolipolise|lipo\w*|pacote|day spa|barba)\b/, 45, true),
    C('prazo', 'Quando', 'Qual dia e horário ficam melhor para você?', WHEN, 35, true),
    C('pagamento', 'Pagamento', 'Prefere pagar no pix, cartão ou parcelado?', PAY, 10),
    C('regiao', 'Região', 'Você é de qual bairro?', WHERE, 10),
  ]),
  P('academia', 'Academia / Studio', '🏋️', ['academia', 'studio', 'pilates', 'crossfit', 'yoga', 'funcional', 'personal', 'luta', 'danca', 'natacao'], [
    C('modalidade', 'Modalidade / objetivo', 'Qual modalidade te interessa? E qual o seu objetivo (emagrecer, ganhar massa, saúde)?', /\b(musculacao|pilates|crossfit|funcional|yoga|natacao|hidro\w*|luta|jiu|muay|boxe|danca|zumba|spinning|emagrecer|perder peso|secar|hipertrofia|ganhar massa|definir|condicionamento|saude|dor nas costas|personal|aula experimental)\b/, 40, true),
    C('horario', 'Horário de treino', 'Que horário você costuma conseguir treinar?', WHEN, 30, true),
    C('plano', 'Plano / pagamento', 'Prefere plano mensal, trimestral ou anual?', /\b(mensal|trimestral|semestral|anual|plano|recorrente|diaria|avulsa?)\b|\b(cartao|pix|boleto|parcel\w*)\b/, 15),
    C('regiao', 'Região', 'Você mora ou trabalha perto da academia?', WHERE, 15),
  ]),
  P('imobiliaria', 'Imobiliária / Corretor', '🏠', ['imob', 'imovel', 'imoveis', 'corretor', 'aluguel', 'construtora', 'incorpora'], [
    C('tipo', 'Compra ou aluguel / imóvel', 'Você procura para comprar ou alugar? Casa ou apartamento?', /\b(comprar|compra|alugar|aluguel|locacao|casa|apartamento|apto|terreno|lote|sobrado|kitnet|kitinete|studio|sala comercial|chacara|cobertura|\d ?quartos?|\d ?dormitorios?|suite)\b/, 30, true),
    C('regiao', 'Região', 'Em qual bairro ou região você procura?', WHERE, 25, true),
    C('orcamento', 'Orçamento / financiamento', 'Qual faixa de valor você tem em mente? Vai financiar ou usar FGTS?', PAY, 30, true),
    C('prazo', 'Prazo para mudar', 'Para quando você pretende se mudar?', WHEN, 15),
  ]),
  P('automotivo', 'Oficina / Automotivo', '🚗', ['oficina', 'auto', 'mecanic', 'carro', 'moto', 'funilaria', 'pneu', 'veicul', 'concession'], [
    C('servico', 'Serviço / problema', 'O que o carro está apresentando ou qual serviço você precisa?', /\b(revisao|troca de oleo|oleo|freio\w*|pastilha\w*|pneu\w*|alinhamento|balanceamento|suspensao|amortecedor\w*|embreagem|motor|barulho|ruido|luz (do painel|acesa)|injecao|ar condicionado|funilaria|pintura|bateria|cambio|superaquec\w*|vazamento)\b/, 40, true),
    C('veiculo', 'Veículo', 'Qual o modelo e ano do veículo?', /\b(carro|moto|gol|onix|hb20|corolla|civic|palio|uno|strada|toro|hilux|s10|ranger|fiat|chevrolet|volkswagen|vw|ford|toyota|honda|hyundai|renault|jeep|nissan|peugeot|citroen|kwid|sandero|creta|compass|renegade|polo|virtus|t-cross|argo|mobi|cg|biz|fan)\b|\b(19|20)\d{2}\b/, 30, true),
    C('prazo', 'Quando pode trazer', 'Quando você consegue trazer o veículo?', WHEN, 20),
    C('pagamento', 'Pagamento', 'Prefere pagar no pix, cartão ou parcelado?', PAY, 10),
  ]),
  P('advocacia', 'Advocacia', '⚖️', ['advoc', 'advog', 'juridic', 'direito', 'escritorio de advocacia'], [
    C('area', 'Tipo de caso', 'Pode me contar resumidamente qual é o seu caso?', /\b(trabalhista|demissao|demitido|rescisao|horas extras|fgts|divorcio|separacao|pensao|guarda|inventario|heranca|testamento|aposentadoria|inss|beneficio|auxilio|consumidor|indenizacao|acidente|contrato|despejo|usucapiao|criminal|processo|multa|negativad\w*|plano de saude)\b/, 45, true),
    C('prazo', 'Urgência', 'Existe algum prazo ou audiência marcada?', /\b(prazo|audiencia|intimacao|citacao|urgente|liminar)\b|\b(hoje|amanha|essa semana|esta semana|semana que vem)\b/, 25, true),
    C('documentos', 'Documentos', 'Você tem documentos do caso (contrato, carta, processo)?', /\b(documento\w*|contrato|carta|comprovante|holerite|ctps|carteira de trabalho|numero do processo|print\w*|laudo)\b/, 15),
    C('regiao', 'Cidade', 'Você é de qual cidade?', WHERE, 15),
  ]),
  P('educacao', 'Educação / Cursos', '🎓', ['curso', 'escola', 'educa', 'ensino', 'faculdade', 'idioma', 'ingles', 'mentoria', 'treinamento'], [
    C('curso', 'Curso de interesse', 'Qual curso te interessa?', /\b(ingles|espanhol|idioma\w*|informatica|excel|programacao|design|marketing|enem|vestibular|concurso|reforco|graduacao|pos|mba|tecnico|profissionalizante|curso de \w+|aula\w* de \w+)\b/, 40, true),
    C('turno', 'Turno / início', 'Prefere estudar de manhã, tarde, noite ou online? Quer começar quando?', /\b(online|ead|presencial)\b|\b(de manha|a tarde|a noite|sabado|esse mes|mes que vem|proxima turma|hoje|semana que vem)\b/, 30, true),
    C('pagamento', 'Pagamento', 'Prefere pagar à vista ou parcelado?', PAY, 15),
    C('objetivo', 'Objetivo', 'Qual o seu objetivo com o curso?', /\b(trabalho|emprego|promocao|viagem|intercambio|aprovar|passar|carreira|mudar de area|hobby)\b/, 15),
  ]),
]

const byId = new Map(PLAYBOOKS.map(p => [p.id, p]))
const getPlaybook = (id) => byId.get(id) || byId.get('padrao')

function suggestPlaybook(nicheText) {
  const t = fold(nicheText)
  if (!t.trim()) return null
  return PLAYBOOKS.find(p => p.keywords.some(k => t.includes(k))) || null
}

// Avalia uma mensagem do lead contra o roteiro e junta com o que ele já tinha respondido.
// prev: { answers } · extraDisqualify: palavras do dono separadas por vírgula ("outra cidade, atacado")
function evaluate(prevAnswers, text, playbook, { intentScore = 0, minScore = 60, extraDisqualify = '', at = new Date().toISOString() } = {}) {
  const t = fold(text)
  const answers = { ...(prevAnswers || {}) }
  const found = []
  for (const c of playbook.criteria) {
    if (answers[c.key]) continue
    const m = t.match(c.re)
    if (m) { answers[c.key] = { value: String(m[0]).trim().slice(0, 80), at }; found.push(c.key) }
  }
  const extra = String(extraDisqualify || '').split(',').map(s => fold(s).trim()).filter(s => s.length >= 3)
  const disq = REFUSAL.test(t) ? 'Recusou ou já resolveu com outro' : (extra.find(w => t.includes(w)) ? `Fora do perfil: "${extra.find(w => t.includes(w))}"` : null)
  const score = scoreOf(answers, playbook, intentScore)
  const missing = playbook.criteria.filter(c => !answers[c.key])
  const requiredOk = playbook.criteria.every(c => !c.required || answers[c.key])
  return { answers, found, score, missing: missing.map(c => c.key), qualified: !disq && requiredOk && score >= minScore, disqualified: disq }
}

function scoreOf(answers, playbook, intentScore = 0) {
  const base = playbook.criteria.reduce((s, c) => s + (answers?.[c.key] ? c.weight : 0), 0)
  // Intenção de compra (preço, agendar, "quero fechar") ajuda, mas não substitui as respostas.
  const bonus = intentScore >= 75 ? 15 : intentScore >= 40 ? 8 : 0
  return Math.min(100, base + bonus)
}

// Próxima pergunta: primeiro as obrigatórias, na ordem do roteiro.
function nextQuestion(answers, playbook) {
  const open = playbook.criteria.filter(c => !answers?.[c.key])
  const c = open.find(x => x.required) || open[0]
  return c ? c.question : ''
}

// Variáveis: {nome} {empresa} {pergunta} {interesse} {sobre_interesse}
function render(text, vars) {
  const out = String(text || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])))
  // Sem nome: "Oi {nome}! …" → "Oi! …" e "{nome}, conseguiu…" → "Conseguiu…".
  const clean = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim().replace(/^[,.!?]\s*/, '')
  return clean.replace(/^./, (c) => c.toUpperCase())
}

function interestOf(answers, playbook) {
  const first = playbook.criteria[0]
  return answers?.[first.key]?.value || ''
}

function firstName(name) {
  const n = String(name || '').trim()
  if (!n || /^\+?[\d\s()-]+$/.test(n) || /^(tg|fb|ig)\d/.test(n)) return ''
  return n.split(/\s+/)[0].replace(/^./, (c) => c.toUpperCase())
}

function varsFor(lead, playbook, settings) {
  const interesse = interestOf(lead.answers, playbook)
  return {
    nome: firstName(lead.contact_name),
    empresa: settings.business_name || 'nossa equipe',
    pergunta: nextQuestion(lead.answers, playbook),
    interesse,
    sobre_interesse: interesse ? ` sobre ${interesse}` : '',
  }
}

// Lista pública (tela): sem as regex.
function publicPlaybook(p) {
  return {
    id: p.id, name: p.name, emoji: p.emoji,
    criteria: p.criteria.map(({ key, label, question, weight, required }) => ({ key, label, question, weight, required })),
    followups: p.followups, reengage: p.reengage,
  }
}

module.exports = { PLAYBOOKS, DEFAULT_FOLLOWUPS, DEFAULT_REENGAGE, getPlaybook, suggestPlaybook, evaluate, scoreOf, nextQuestion, render, varsFor, firstName, publicPlaybook, fold }
