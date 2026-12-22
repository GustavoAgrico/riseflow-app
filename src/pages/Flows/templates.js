// Modelos prontos de funil, por segmento, no formato que o servidor executa (server/flowEngine.js).
// Cada modelo abre no editor para a pessoa ajustar os textos antes de ativar.
// Só usa nós que o motor executa: gatilho por palavra-chave ou primeiro contato, texto, aguardar
// resposta (salva em variável), condição, tag, tarefa no CRM, IA e transferir para humano.
import { Briefcase, Stethoscope, Home, ShoppingBag, UtensilsCrossed, GraduationCap, Wrench, LayoutGrid, Sparkles } from 'lucide-react'

export const SEGMENTS = [
  { id: 'todos', label: 'Todos', Icon: Sparkles },
  { id: 'empresarios', label: 'Empresários e consultoria', Icon: Briefcase },
  { id: 'saude', label: 'Clínicas e saúde', Icon: Stethoscope },
  { id: 'imoveis', label: 'Imobiliária', Icon: Home },
  { id: 'varejo', label: 'Loja e varejo', Icon: ShoppingBag },
  { id: 'restaurante', label: 'Restaurante e delivery', Icon: UtensilsCrossed },
  { id: 'educacao', label: 'Cursos e educação', Icon: GraduationCap },
  { id: 'servicos', label: 'Serviços e agências', Icon: Wrench },
  { id: 'geral', label: 'Para qualquer negócio', Icon: LayoutGrid },
]

const EDGE = { type: 'smoothstep', animated: true, style: { stroke: '#FF6B35', strokeWidth: 2 } }
// Nó na coluna c (0 = centro, -1 esquerda, 1 direita) e linha r.
const n = (id, type, c, r, data) => ({ id, type, position: { x: 300 + c * 400, y: 40 + r * 480 }, data })
const e = (source, target, sourceHandle) => ({ id: `e-${source}-${target}${sourceHandle ? `-${sourceHandle}` : ''}`, source, target, ...(sourceHandle ? { sourceHandle } : {}), ...EDGE })

const kw = (keywords) => ({ keywords, exactMatch: false, ignoreCase: true })
const text = (t) => ({ text: t, delay: 2 })
// Mensagem com pausa maior, como alguém digitando.
const human = (t, delay = 7) => ({ text: t, delay })
const wait = (saveAs, waitValue = 24, waitUnit = 'hours') => ({ saveAs, waitValue, waitUnit })
const contains = (varName, varValue) => ({ operator: 'varContains', varName, varValue })
const tags = (...list) => ({ tags: list })
const task = (title, due = 'hoje') => ({ title, due })
const transfer = (notice) => ({ assignTo: '', notice })

// Respostas que contam como "falou do desafio da empresa" (a condição usa "contém").
// Um "olá" ou "tudo bem" não passa e o funil pede de novo.
export const DESAFIO_OK = 'venda,vender,comercial,cliente,marketing,gest,administra,process,organiza,planej,estrat,equipe,time,pessoa,funcion,colaborador,contrat,lideran,financ,caixa,dinheiro,lucr,fatur,custo,dívida,divida,cresc,resultado,produ,opera,tempo,todos,todas'

export const FLOW_TEMPLATES = [
  // ── Empresários e consultoria ────────────────────────────────────────────
  {
    id: 'diagnostico-empresarial', segment: 'empresarios', label: 'Diagnóstico empresarial gratuito',
    desc: 'Oferece o diagnóstico, descobre o maior desafio e o tamanho da empresa e cria a tarefa para agendar',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('diagnóstico,diagnostico,consultoria,análise,analise')),
      // Tom de conversa entre pessoas: primeiro nome, frases curtas, pausa de "digitação" e
      // nada de "vou te passar para o especialista" — quem assume depois continua a mesma conversa.
      n('a', 'actionSendText', 0, 1, human('Oi, {{primeiro_nome}}, tudo bem?\n\nNosso diagnóstico empresarial é gratuito e mostra oportunidades de melhoria na gestão, no direcionamento e nos resultados da sua empresa.\n\nPra eu já ir preparando a análise: hoje o maior desafio está em vendas, gestão, equipe ou financeiro?', 5)),
      n('b', 'actionWaitReply', 0, 2, wait('desafio')),
      n('v', 'actionCondition', 0, 3, contains('desafio', DESAFIO_OK)),
      n('r', 'actionSendText', -1, 3, human('Desculpa, acho que não entendi direito 😅\nMe conta: hoje o que mais pesa aí na empresa é vendas, gestão, equipe ou financeiro?')),
      n('b2', 'actionWaitReply', -1, 4, wait('desafio')),
      n('v2', 'actionCondition', -1, 5, contains('desafio', DESAFIO_OK)),
      n('r2', 'actionSendText', -2, 5, human('Pode ser numa palavra só, tipo "vendas" ou "financeiro". Qual área você sente que mais precisa de atenção agora?')),
      n('c', 'actionSendText', 0, 6, human('Entendi, faz sentido. E hoje vocês são quantas pessoas na empresa?')),
      n('d', 'actionWaitReply', 0, 7, wait('equipe')),
      n('f', 'actionApplyTag', 0, 8, tags('diagnostico-empresarial')),
      n('g', 'actionCreateTask', 0, 9, task('Agendar diagnóstico com {{nome}} · desafio: {{desafio}} · equipe: {{equipe}}')),
      n('h', 'actionSendText', 0, 10, human('Perfeito, {{primeiro_nome}}! O diagnóstico leva uns 40 minutos, online. Pra você fica melhor de manhã ou à tarde?')),
      n('i', 'actionWaitReply', 0, 11, wait('periodo')),
      n('j', 'actionTransfer', 0, 12, { ...transfer('Combinado! Vou olhar a agenda aqui e já te mando o horário certinho.'), delay: 6 }),
      n('x', 'actionSendText', 1, 3, human('Oi, {{primeiro_nome}}! Conseguiu ver minha mensagem? Se preferir, me diz só o maior desafio da empresa hoje que eu sigo daqui.')),
    ],
    // Resposta fora do assunto ("olá", "tudo bem") → pede de novo com outras palavras e volta a
    // aguardar; da segunda vez em diante usa a variação r2, para não repetir a mesma frase.
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'v', 'replied'), e('b', 'x', 'timeout'), e('x', 'b2'),
      e('v', 'c', 'yes'), e('v', 'r', 'no'), e('r', 'b2'), e('b2', 'v2', 'replied'), e('v2', 'c', 'yes'), e('v2', 'r2', 'no'), e('r2', 'b2'),
      e('c', 'd'), e('d', 'f', 'replied'), e('d', 'f', 'timeout'), e('f', 'g'), e('g', 'h'), e('h', 'i'), e('i', 'j', 'replied'), e('i', 'j', 'timeout')],
  },
  {
    id: 'qualifica-decisor', segment: 'empresarios', label: 'Qualificação do decisor (B2B)',
    desc: 'Descobre se quem fala é o dono ou sócio; com o decisor pega o faturamento, sem ele pede uma indicação',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('proposta,orçamento,orcamento,contratar,parceria')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Que bom ter você aqui.\n\nPara eu direcionar certo: você é o dono ou sócio da empresa?')),
      n('b', 'actionWaitReply', 0, 2, wait('decisor')),
      n('c', 'actionCondition', 0, 3, contains('decisor', 'sim,sou,dono,dona,sócio,socio,sócia,socia,proprietário,proprietaria,ceo,diretor')),
      n('d', 'actionApplyTag', -1, 4, tags('decisor')),
      n('f', 'actionSendText', -1, 5, text('Ótimo! Qual é, mais ou menos, o faturamento mensal da empresa? Até 50 mil, de 50 a 200 mil, ou acima de 200 mil?')),
      n('g', 'actionWaitReply', -1, 6, wait('faturamento')),
      n('h', 'actionCreateTask', -1, 7, task('Proposta para {{nome}} (decisor) · faturamento: {{faturamento}}')),
      n('i', 'actionTransfer', -1, 8, transfer('Obrigado! Um consultor vai continuar com você por aqui.')),
      n('j', 'actionApplyTag', 1, 4, tags('nao-decisor')),
      n('k', 'actionSendText', 1, 5, text('Entendi! Quem cuida dessa decisão na empresa? Pode me passar o nome e o contato, ou combinamos uma conversa com essa pessoa junto com você.')),
      n('l', 'actionWaitReply', 1, 6, wait('indicacao')),
      n('m', 'actionCreateTask', 1, 7, task('Falar com o decisor indicado por {{nome}}: {{indicacao}}')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd', 'yes'), e('c', 'j', 'no'), e('d', 'f'), e('f', 'g'), e('g', 'h', 'replied'), e('h', 'i'), e('j', 'k'), e('k', 'l'), e('l', 'm', 'replied')],
  },
  {
    id: 'reuniao-apresentacao', segment: 'empresarios', label: 'Agendar reunião de apresentação',
    desc: 'Pede o melhor dia e horário, confirma e cria a tarefa para mandar o convite',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('reunião,reuniao,apresentação,apresentacao,agendar,call')),
      n('a', 'actionSendText', 0, 1, text('Claro, {{nome}}! A conversa leva uns 30 minutos, online.\n\nQual dia e horário ficam melhores para você esta semana?')),
      n('b', 'actionWaitReply', 0, 2, wait('horario')),
      n('c', 'actionApplyTag', 0, 3, tags('reuniao-pedida')),
      n('d', 'actionCreateTask', 0, 4, task('Mandar convite de reunião para {{nome}}: {{horario}}')),
      n('f', 'actionSendText', 0, 5, text('Combinado! Vou te mandar o convite com o link logo mais. Até lá!')),
      n('x', 'actionSendText', 1, 3, text('Oi, {{nome}}! Ainda quer marcar a apresentação? Me diga um dia e horário que eu reservo para você.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('b', 'x', 'timeout'), e('c', 'd'), e('d', 'f')],
  },
  {
    id: 'mentoria-evento', segment: 'empresarios', label: 'Inscrição em evento ou mentoria',
    desc: 'Confirma o interesse no evento, pega o nome da empresa e o cargo e marca o inscrito',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('evento,palestra,workshop,mentoria,imersão,imersao,inscrição,inscricao')),
      n('a', 'actionSendText', 0, 1, text('Oi, {{nome}}! Que bom que você quer participar.\n\nPara garantir sua vaga: qual o nome da sua empresa e o seu cargo?')),
      n('b', 'actionWaitReply', 0, 2, wait('empresa')),
      n('c', 'actionApplyTag', 0, 3, tags('inscrito-evento')),
      n('d', 'actionCreateTask', 0, 4, task('Confirmar inscrição de {{nome}} · {{empresa}}')),
      n('f', 'actionSendText', 0, 5, text('Inscrição recebida! Vou te mandar por aqui a confirmação com data, horário e local.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f')],
  },

  // ── Clínicas e saúde ─────────────────────────────────────────────────────
  {
    id: 'agendar-consulta', segment: 'saude', label: 'Agendamento de consulta',
    desc: 'Pergunta o procedimento e o melhor período e deixa a recepção com a tarefa de confirmar',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('consulta,agendar,marcar,horário,horario,avaliação,avaliacao')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Vamos marcar seu horário.\n\nQual consulta ou procedimento você procura?')),
      n('b', 'actionWaitReply', 0, 2, wait('procedimento')),
      n('c', 'actionSendText', 0, 3, text('Certo! Qual período fica melhor: manhã, tarde ou noite? Se tiver um dia de preferência, pode dizer também.')),
      n('d', 'actionWaitReply', 0, 4, wait('periodo')),
      n('f', 'actionApplyTag', 0, 5, tags('agendamento')),
      n('g', 'actionCreateTask', 0, 6, task('Agendar {{procedimento}} para {{nome}} · {{periodo}}')),
      n('h', 'actionSendText', 0, 7, text('Recebido! Nossa recepção vai confirmar o horário com você em instantes.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f', 'replied'), e('d', 'f', 'timeout'), e('f', 'g'), e('g', 'h')],
  },
  {
    id: 'orcamento-procedimento', segment: 'saude', label: 'Orçamento de procedimento',
    desc: 'Entende o que a pessoa quer, a IA tira as dúvidas iniciais e a equipe assume para o valor',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('valor,preço,preco,quanto custa,orçamento,orcamento')),
      n('a', 'actionSendText', 0, 1, text('Oi, {{nome}}! Para te passar um valor certinho: qual procedimento você tem interesse?')),
      n('b', 'actionWaitReply', 0, 2, wait('procedimento')),
      n('c', 'actionAIReply', 0, 3, { instructions: 'Explique de forma simples e acolhedora como funciona o procedimento que a pessoa citou ({{procedimento}}). Não passe preço nem prometa resultado; diga que a equipe vai enviar o valor e tirar as dúvidas.', useSavedConfig: true, maxTokens: 300 }),
      n('d', 'actionApplyTag', 0, 4, tags('orcamento')),
      n('f', 'actionTransfer', 0, 5, transfer('Vou te passar para a nossa equipe com o valor e as formas de pagamento.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f')],
  },

  // ── Imobiliária ──────────────────────────────────────────────────────────
  {
    id: 'atendimento-imovel', segment: 'imoveis', label: 'Busca de imóvel',
    desc: 'Pergunta compra ou aluguel, região e faixa de valor e cria a tarefa para o corretor separar opções',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('imóvel,imovel,apartamento,casa,aluguel,alugar,comprar,terreno')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Vou te ajudar a achar o imóvel certo.\n\nVocê quer comprar ou alugar?')),
      n('b', 'actionWaitReply', 0, 2, wait('negocio')),
      n('c', 'actionSendText', 0, 3, text('E em qual região ou bairro?')),
      n('d', 'actionWaitReply', 0, 4, wait('regiao')),
      n('f', 'actionSendText', 0, 5, text('Até quanto você pretende investir (ou pagar por mês, no caso de aluguel)?')),
      n('g', 'actionWaitReply', 0, 6, wait('valor')),
      n('h', 'actionApplyTag', 0, 7, tags('lead-imovel')),
      n('i', 'actionCreateTask', 0, 8, task('Separar imóveis para {{nome}}: {{negocio}} em {{regiao}}, até {{valor}}')),
      n('j', 'actionSendText', 0, 9, text('Perfeito! Um corretor vai te mandar as melhores opções por aqui ainda hoje.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f', 'replied'), e('f', 'g'), e('g', 'h', 'replied'), e('g', 'h', 'timeout'), e('h', 'i'), e('i', 'j')],
  },
  {
    id: 'visita-imovel', segment: 'imoveis', label: 'Agendar visita',
    desc: 'Marca a visita ao imóvel e cria a tarefa para o corretor confirmar',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('visita,visitar,conhecer o imóvel,conhecer o imovel,ver o imóvel,ver o imovel')),
      n('a', 'actionSendText', 0, 1, text('Ótimo, {{nome}}! Qual dia e horário ficam bons para a visita?')),
      n('b', 'actionWaitReply', 0, 2, wait('horario')),
      n('c', 'actionApplyTag', 0, 3, tags('visita-pedida')),
      n('d', 'actionCreateTask', 0, 4, task('Confirmar visita com {{nome}}: {{horario}}')),
      n('f', 'actionSendText', 0, 5, text('Anotado! O corretor confirma com você o endereço e o horário.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f')],
  },

  // ── Loja e varejo ────────────────────────────────────────────────────────
  {
    id: 'pedido-loja', segment: 'varejo', label: 'Pedido e catálogo',
    desc: 'Pergunta o produto, tamanho ou modelo e passa para o vendedor fechar',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('catálogo,catalogo,produto,produtos,comprar,tem disponível,tem disponivel,estoque')),
      n('a', 'actionSendText', 0, 1, text('Oi, {{nome}}! Que bom te ver por aqui.\n\nQual produto você procura? Se tiver, me diga também o tamanho, a cor ou o modelo.')),
      n('b', 'actionWaitReply', 0, 2, wait('produto')),
      n('c', 'actionApplyTag', 0, 3, tags('interesse-compra')),
      n('d', 'actionTransfer', 0, 4, transfer('Vou ver a disponibilidade e já te passo o valor!')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd')],
  },
  {
    id: 'recupera-interesse', segment: 'varejo', label: 'Recuperação de interesse',
    desc: 'Retoma quem pediu preço e sumiu: segue o atendimento se responder, ou manda um lembrete',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('preço,preco,valor,quanto,interesse')),
      n('a', 'actionSendText', 0, 1, text('Oi, {{nome}}! Posso te ajudar a escolher? É só me dizer o que você procura.')),
      n('b', 'actionWaitReply', 0, 2, wait('resposta', 3, 'hours')),
      n('c', 'actionTransfer', -1, 3, transfer('Já te respondo com os detalhes!')),
      n('d', 'actionSendText', 1, 3, text('Oi, {{nome}}! Ficou com alguma dúvida? Se quiser, separo o produto para você.')),
      n('f', 'actionApplyTag', 1, 4, tags('interesse-frio')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('b', 'd', 'timeout'), e('d', 'f')],
  },

  // ── Restaurante e delivery ───────────────────────────────────────────────
  {
    id: 'pedido-delivery', segment: 'restaurante', label: 'Pedido pelo WhatsApp',
    desc: 'Recebe o pedido e o endereço e passa para a equipe confirmar valor e tempo de entrega',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('cardápio,cardapio,pedido,pedir,delivery,entrega')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Me diga o que vai querer e, se for entrega, o endereço completo.')),
      n('b', 'actionWaitReply', 0, 2, wait('pedido', 30, 'minutes')),
      n('c', 'actionApplyTag', 0, 3, tags('pedido')),
      n('d', 'actionTransfer', 0, 4, transfer('Pedido recebido! Já confirmamos o valor e o tempo de entrega.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd')],
  },
  {
    id: 'reserva-mesa', segment: 'restaurante', label: 'Reserva de mesa',
    desc: 'Pega dia, horário e número de pessoas e cria a tarefa para confirmar a reserva',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('reserva,reservar,mesa')),
      n('a', 'actionSendText', 0, 1, text('Oi, {{nome}}! Para qual dia, horário e quantas pessoas é a reserva?')),
      n('b', 'actionWaitReply', 0, 2, wait('reserva')),
      n('c', 'actionCreateTask', 0, 3, task('Confirmar reserva de {{nome}}: {{reserva}}')),
      n('d', 'actionSendText', 0, 4, text('Anotado! Confirmamos a sua reserva em instantes.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd')],
  },

  // ── Cursos e educação ────────────────────────────────────────────────────
  {
    id: 'matricula-curso', segment: 'educacao', label: 'Interesse em curso',
    desc: 'Descobre o curso e o objetivo do aluno e cria a tarefa para mandar a proposta',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('curso,matrícula,matricula,aula,turma,mensalidade')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Qual curso te interessa?')),
      n('b', 'actionWaitReply', 0, 2, wait('curso')),
      n('c', 'actionSendText', 0, 3, text('Legal! E qual é o seu objetivo com ele? Assim te indico a melhor turma.')),
      n('d', 'actionWaitReply', 0, 4, wait('objetivo')),
      n('f', 'actionApplyTag', 0, 5, tags('interessado-curso')),
      n('g', 'actionCreateTask', 0, 6, task('Enviar proposta do curso {{curso}} para {{nome}} · objetivo: {{objetivo}}')),
      n('h', 'actionSendText', 0, 7, text('Obrigado! Vou te mandar os horários, os valores e como fazer a matrícula.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f', 'replied'), e('d', 'f', 'timeout'), e('f', 'g'), e('g', 'h')],
  },

  // ── Serviços e agências ──────────────────────────────────────────────────
  {
    id: 'orcamento-servico', segment: 'servicos', label: 'Pedido de orçamento',
    desc: 'Entende o serviço e o prazo e cria a tarefa para montar o orçamento',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('orçamento,orcamento,serviço,servico,cotação,cotacao')),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Me conta qual serviço você precisa e um pouco do que espera do resultado.')),
      n('b', 'actionWaitReply', 0, 2, wait('servico')),
      n('c', 'actionSendText', 0, 3, text('Entendi! Para quando você precisa?')),
      n('d', 'actionWaitReply', 0, 4, wait('prazo')),
      n('f', 'actionApplyTag', 0, 5, tags('orcamento')),
      n('g', 'actionCreateTask', 0, 6, task('Montar orçamento para {{nome}}: {{servico}} · prazo: {{prazo}}')),
      n('h', 'actionSendText', 0, 7, text('Perfeito! Vou preparar o orçamento e te mando por aqui.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd'), e('d', 'f', 'replied'), e('d', 'f', 'timeout'), e('f', 'g'), e('g', 'h')],
  },
  {
    id: 'onboarding-cliente', segment: 'servicos', label: 'Boas-vindas a cliente novo',
    desc: 'Quando o cliente fecha, dá as boas-vindas, pergunta o objetivo e cria a tarefa de início',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('fechado,contratei,fechei,assinei,vamos começar,vamos comecar')),
      n('a', 'actionSendText', 0, 1, text('Seja muito bem-vindo(a), {{nome}}! Que alegria ter você com a gente.')),
      n('b', 'actionApplyTag', 0, 2, tags('cliente-novo')),
      n('c', 'actionSendText', 0, 3, text('Para começarmos do jeito certo: qual é o principal resultado que você quer alcançar nos próximos 3 meses?')),
      n('d', 'actionWaitReply', 0, 4, wait('objetivo', 2, 'days')),
      n('f', 'actionCreateTask', 0, 5, task('Reunião de início com {{nome}} · objetivo: {{objetivo}}', 'amanha')),
      n('g', 'actionSendText', 0, 6, text('Anotado! Vamos marcar uma conversa de início para montar o plano.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c'), e('c', 'd'), e('d', 'f', 'replied'), e('d', 'f', 'timeout'), e('f', 'g')],
  },

  // ── Para qualquer negócio ────────────────────────────────────────────────
  {
    id: 'boas-vindas-menu', segment: 'geral', label: 'Boas-vindas com menu',
    desc: 'Recebe quem chama pela primeira vez, mostra opções e manda para vendas ou suporte',
    nodes: [
      n('t', 'triggerFirstContact', 0, 0, {}),
      n('a', 'actionSendText', 0, 1, text('Olá, {{nome}}! Seja bem-vindo(a) 👋\n\nComo posso te ajudar?\n\n1 - Quero comprar ou fazer um orçamento\n2 - Preciso de suporte\n3 - Outro assunto')),
      n('b', 'actionWaitReply', 0, 2, wait('opcao')),
      n('c', 'actionCondition', 0, 3, contains('opcao', '1,comprar,orçamento,orcamento,preço,preco')),
      n('d', 'actionApplyTag', -1, 4, tags('lead-vendas')),
      n('f', 'actionTransfer', -1, 5, transfer('Ótimo! Vou te passar para o nosso time comercial.')),
      n('g', 'actionCondition', 1, 4, contains('opcao', '2,suporte,problema,ajuda')),
      n('h', 'actionApplyTag', 0, 5, tags('suporte')),
      n('i', 'actionTransfer', 0, 6, transfer('Certo! Um atendente do suporte já vai falar com você.')),
      n('j', 'actionTransfer', 2, 5, transfer('Tudo bem! Um atendente já vai te responder.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd', 'yes'), e('c', 'g', 'no'), e('d', 'f'), e('g', 'h', 'yes'), e('g', 'j', 'no'), e('h', 'i')],
  },
  {
    id: 'suporte-ia', segment: 'geral', label: 'Suporte com IA',
    desc: 'A IA responde a dúvida e passa para uma pessoa quando o cliente pede',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('ajuda,suporte,problema,erro,dúvida,duvida')),
      n('a', 'actionAIReply', 0, 1, { instructions: 'Você é o suporte da empresa. Seja educado e objetivo e resolva a dúvida. Se não souber, diga que vai verificar; nunca invente. No fim, diga que a pessoa pode escrever ATENDENTE para falar com alguém da equipe.', useSavedConfig: true, maxTokens: 400 }),
      n('b', 'actionWaitReply', 0, 2, wait('resposta', 2, 'hours')),
      n('c', 'actionCondition', 0, 3, contains('resposta', 'atendente,humano,pessoa,não resolveu,nao resolveu')),
      n('d', 'actionTransfer', -1, 4, transfer('Claro! Vou te passar para alguém da equipe.')),
      n('f', 'actionAIReply', 1, 4, { instructions: 'Continue ajudando com a nova mensagem do cliente: {{resposta}}. Se não conseguir resolver, ofereça falar com um atendente.', useSavedConfig: true, maxTokens: 400 }),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd', 'yes'), e('c', 'f', 'no')],
  },
  {
    id: 'pesquisa-satisfacao', segment: 'geral', label: 'Pesquisa de satisfação',
    desc: 'Pede uma nota de 1 a 5; nota alta pede avaliação, nota baixa cria tarefa para o gestor ligar',
    nodes: [
      n('t', 'triggerKeyword', 0, 0, kw('obrigado,obrigada,resolvido,resolveu,valeu')),
      n('a', 'actionSendText', 0, 1, text('Foi um prazer te atender, {{nome}}! De 1 a 5, que nota você dá para o nosso atendimento?')),
      n('b', 'actionWaitReply', 0, 2, wait('nota')),
      n('c', 'actionCondition', 0, 3, contains('nota', '4,5,ótimo,otimo,excelente,perfeito')),
      n('d', 'actionApplyTag', -1, 4, tags('promotor')),
      n('f', 'actionSendText', -1, 5, text('Que bom! Se puder, deixe uma avaliação para a gente no Google. Ajuda muito!')),
      n('g', 'actionApplyTag', 1, 4, tags('detrator')),
      n('h', 'actionCreateTask', 1, 5, task('Ligar para {{nome}}: nota {{nota}} no atendimento')),
      n('i', 'actionSendText', 1, 6, text('Sentimos muito. Um responsável vai falar com você para entender o que aconteceu.')),
    ],
    edges: [e('t', 'a'), e('a', 'b'), e('b', 'c', 'replied'), e('c', 'd', 'yes'), e('c', 'g', 'no'), e('d', 'f'), e('g', 'h'), e('h', 'i')],
  },
]

// Cópia nova a cada uso: o editor altera os nós no lugar.
export const instantiate = (tpl) => ({ name: tpl.label, nodes: structuredClone(tpl.nodes), edges: structuredClone(tpl.edges) })
