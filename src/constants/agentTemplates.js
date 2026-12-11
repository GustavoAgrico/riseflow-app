// Modelos prontos para os agentes de IA (WhatsApp = Agente de Agendamento, Ligação = Agente de Ligação).
// Servem de referência para quem está configurando pela primeira vez: escolhe o tipo de negócio,
// preenche os campos e depois troca o que não for verdade para o seu caso.
// Preços ficam de fora de propósito: o agente repete o que está escrito, e um preço de exemplo
// viraria promessa para cliente de verdade.

// Roteiro de "como escrever" (vira o placeholder dos campos e o passo a passo da tela).
export const WRITING_GUIDE = [
  ['O que fazemos', 'Uma frase direta. Ex.: "Criamos sites e lojas virtuais para pequenas empresas."'],
  ['Para quem', 'Quem é o cliente ideal. Ex.: "comércios, clínicas e prestadores de serviço de todo o Brasil".'],
  ['O que está incluso', 'O que a pessoa recebe. Ex.: "domínio, hospedagem no 1º ano, até 5 páginas, botão de WhatsApp".'],
  ['Diferenciais', 'Por que escolher vocês. Ex.: "entrega em até 15 dias, suporte por WhatsApp, 200 clientes atendidos".'],
  ['Como funciona', 'Os passos. Ex.: "reunião online de 30 min → proposta no mesmo dia → início após o sinal".'],
  ['Preço e pagamento', 'Diga se o agente pode falar valores. Ex.: "a partir de R$ 1.500; Pix ou cartão em até 10x" ou "valor só na reunião".'],
  ['O que NÃO dizer', 'Limites. Ex.: "não prometer prazo menor que 10 dias; não dar desconto; dúvidas técnicas vão para a equipe".'],
]
export const GUIDE_PLACEHOLDER = WRITING_GUIDE.map(([t]) => `${t}: …`).join('\n')

const ONLINE = 'Online: o link da videochamada vai pelo WhatsApp'
const svc = (name, duration, notes = '') => ({ name, duration, price: '', notes })

// Cada modelo: whatsapp = campos do Agente de Agendamento; ligacao = campos do Agente de Ligação.
export const AGENT_TEMPLATES = [
  {
    id: 'sites', label: 'Criação de sites', kind: 'outro', online: true,
    services: [svc('Reunião de orçamento de site', 30, 'online'), svc('Reunião de orçamento de loja virtual', 30, 'online')],
    about: `O que fazemos: criamos sites profissionais e lojas virtuais.
Para quem: pequenas e médias empresas, profissionais liberais e comércios de todo o Brasil.
O que está incluso: site responsivo (funciona bem no celular), domínio e hospedagem no primeiro ano, botão de WhatsApp, formulário de contato e configuração no Google.
Diferenciais: atendimento próximo, entrega rápida e suporte depois da entrega.
Como funciona: reunião online de 30 minutos para entender o projeto → proposta com valor e prazo → início após a aprovação.
Preço e pagamento: o orçamento é passado na reunião, depois de entender o projeto.
O que NÃO dizer: não prometa prazo nem valor antes da reunião.`,
    handoff: 'site já pronto com problema, alteração em site existente, parcerias',
    questions: 'Que tipo de site precisa (institucional, loja virtual, página de vendas)?\nJá tem site ou domínio?\nO que quer que o site faça por você (vender, captar contatos, passar credibilidade)?\nPara quando precisa?\nJá tem uma ideia de investimento?',
    info: 'Atendemos todo o Brasil de forma online. O orçamento é passado na reunião.',
  },
  {
    id: 'marketing', label: 'Agência de marketing / tráfego pago', kind: 'outro', online: true,
    services: [svc('Diagnóstico gratuito de marketing', 45, 'online')],
    about: `O que fazemos: gestão de tráfego pago (Meta e Google Ads), redes sociais e estratégia de vendas online.
Para quem: empresas que querem vender mais pela internet e atrair clientes todo mês.
O que está incluso: planejamento, criação e gestão das campanhas, relatórios mensais e reunião de acompanhamento.
Diferenciais: foco em resultado (contatos e vendas, não só curtidas) e relatórios claros.
Como funciona: diagnóstico gratuito online de 45 minutos → proposta personalizada → início das campanhas.
Preço e pagamento: o valor depende do plano e é apresentado depois do diagnóstico. A verba de anúncios é paga direto às plataformas.
O que NÃO dizer: não garanta número de vendas nem resultado em prazo fixo.`,
    handoff: 'cliente atual pedindo relatório, problema em campanha no ar, cobrança',
    questions: 'Qual é o seu negócio e o que vende?\nJá faz anúncios hoje? Quanto investe por mês?\nComo os clientes chegam até você hoje?\nQual é a sua meta para os próximos meses?',
    info: 'O diagnóstico é gratuito e online.',
  },
  {
    id: 'estetica', label: 'Clínica de estética', kind: 'estetica',
    services: [svc('Avaliação estética', 30, 'gratuita'), svc('Limpeza de pele', 60), svc('Drenagem linfática', 50), svc('Peeling', 45, 'precisa de avaliação antes')],
    about: `O que fazemos: tratamentos estéticos faciais e corporais.
Para quem: quem quer cuidar da pele e do corpo com acompanhamento profissional.
O que está incluso: avaliação para indicar o tratamento certo e acompanhamento entre as sessões.
Diferenciais: profissionais especializados, equipamentos modernos e ambiente acolhedor.
Como funciona: avaliação → plano de tratamento → sessões marcadas pelo WhatsApp.
Preço e pagamento: valores dos procedimentos conforme a lista; pacotes são apresentados na avaliação. Pix e cartão.
O que NÃO dizer: não indique tratamento nem prometa resultado sem avaliação; dúvidas de saúde vão para a equipe.`,
    handoff: 'reação depois de procedimento, gestantes, pacotes e descontos',
    questions: 'Qual tratamento ou resultado procura?\nJá fez algum procedimento estético antes?\nTem alguma data importante chegando?\nPrefere manhã, tarde ou noite?',
    info: 'Chegar 10 minutos antes. Pix e cartão.',
  },
  {
    id: 'odonto', label: 'Odontologia', kind: 'odonto',
    services: [svc('Avaliação odontológica', 30), svc('Limpeza', 45), svc('Avaliação para clareamento', 30), svc('Avaliação para implante ou aparelho', 40)],
    about: `O que fazemos: clínica odontológica com clínico geral e especialidades (limpeza, restauração, clareamento, aparelho e implante).
Para quem: adultos e crianças.
O que está incluso: avaliação com plano de tratamento explicado.
Diferenciais: atendimento humanizado, tecnologia e facilidade de pagamento.
Como funciona: avaliação → orçamento do tratamento → sessões marcadas pelo WhatsApp.
Preço e pagamento: o valor do tratamento é passado depois da avaliação. Pix, cartão e parcelamento.
O que NÃO dizer: não faça diagnóstico pelo WhatsApp; dor forte ou urgência vai direto para a equipe.`,
    handoff: 'dor forte, urgência, convênio, orçamento de tratamento já feito',
    questions: 'O que está sentindo ou o que gostaria de melhorar no sorriso?\nFaz quanto tempo da última consulta?\nTem convênio odontológico?\nPrefere manhã ou tarde?',
    info: 'Trazer documento com foto. Pix, cartão e parcelamento.',
  },
  {
    id: 'clinica', label: 'Clínica médica / consultório', kind: 'clinica',
    services: [svc('Consulta', 30), svc('Retorno', 20, 'até 30 dias depois da consulta')],
    about: `O que fazemos: consultas médicas com atendimento humanizado.
Para quem: pacientes particulares (convênios aceitos conforme lista da recepção).
O que está incluso: consulta e retorno em até 30 dias.
Diferenciais: pontualidade, tempo de consulta sem pressa e fácil agendamento pelo WhatsApp.
Como funciona: agendamento → consulta → retorno, se necessário.
Preço e pagamento: valor da consulta conforme a lista. Pix e cartão.
O que NÃO dizer: nunca dê orientação médica; sintomas, exames e receitas vão para a equipe.`,
    handoff: 'resultado de exame, receita, atestado, convênio',
    questions: 'Qual é o motivo da consulta?\nÉ a primeira vez na clínica?\nTem convênio ou será particular?\nPrefere manhã ou tarde?',
    info: 'Chegar 15 minutos antes com documento e exames anteriores.',
  },
  {
    id: 'psicologia', label: 'Psicologia / terapia', kind: 'consultorio',
    services: [svc('Primeira sessão', 50), svc('Sessão de terapia', 50)],
    about: `O que fazemos: psicoterapia para adultos, presencial e online.
Para quem: quem está passando por ansiedade, estresse, luto, conflitos ou quer se conhecer melhor.
O que está incluso: sessões de 50 minutos com sigilo total.
Diferenciais: escuta acolhedora, horários flexíveis e atendimento online para todo o Brasil.
Como funciona: primeira sessão para se conhecerem → frequência combinada (geralmente semanal).
Preço e pagamento: valor por sessão conforme a lista. Pix.
O que NÃO dizer: não faça perguntas sobre o problema da pessoa por mensagem; crise ou risco vai imediatamente para a equipe (e indique o CVV, 188).`,
    handoff: 'crise, risco à vida, relatório ou laudo, convênio',
    questions: 'Prefere atendimento presencial ou online?\nJá fez terapia antes?\nQuais dias e horários funcionam melhor?',
    info: 'Sessões presenciais ou online. Desmarcações com 24 horas de antecedência.',
  },
  {
    id: 'salao', label: 'Salão / barbearia', kind: 'salao',
    services: [svc('Corte feminino', 60), svc('Corte masculino', 30), svc('Barba', 30), svc('Escova', 45), svc('Coloração', 120, 'tempo pode variar')],
    about: `O que fazemos: cortes, coloração, escova, barba e tratamentos para cabelo.
Para quem: público feminino e masculino.
O que está incluso: atendimento com hora marcada, sem fila.
Diferenciais: profissionais experientes, produtos de qualidade e ambiente confortável.
Como funciona: escolha o serviço → marcamos o horário → lembrete na véspera.
Preço e pagamento: valores conforme a lista. Pix, cartão e dinheiro.
O que NÃO dizer: química e coloração podem precisar de avaliação; não garanta resultado de cor sem ver o cabelo.`,
    handoff: 'reclamação de serviço, mechas e química complexa, noivas e eventos',
    questions: 'Qual serviço deseja?\nTem preferência de profissional?\nQual dia e horário fica melhor?',
    info: 'Atrasos acima de 15 minutos podem precisar remarcar. Pix, cartão e dinheiro.',
  },
  {
    id: 'advocacia', label: 'Advocacia', kind: 'outro', online: true,
    services: [svc('Consulta inicial', 45, 'presencial ou online')],
    about: `O que fazemos: escritório de advocacia (ajuste as áreas: trabalhista, família, previdenciário, empresarial…).
Para quem: pessoas e empresas que precisam de orientação ou de um processo.
O que está incluso: consulta inicial para entender o caso e explicar os caminhos possíveis.
Diferenciais: atendimento próximo, linguagem simples e acompanhamento do processo.
Como funciona: consulta inicial → proposta de honorários → início do trabalho.
Preço e pagamento: o valor da consulta e dos honorários é passado pela equipe.
O que NÃO dizer: nunca dê parecer jurídico nem diga se a pessoa "tem direito"; prazos processuais urgentes vão para a equipe.`,
    handoff: 'prazo urgente, processo em andamento, honorários',
    questions: 'Sobre qual assunto precisa de ajuda?\nJá existe processo em andamento?\nTem algum prazo próximo?\nPrefere atendimento presencial ou online?',
    info: 'Traga documentos relacionados ao caso para a consulta.',
  },
  {
    id: 'imobiliaria', label: 'Imobiliária / corretor', kind: 'outro',
    services: [svc('Visita a imóvel', 60), svc('Avaliação de imóvel', 60, 'no endereço do imóvel')],
    about: `O que fazemos: venda e locação de imóveis residenciais e comerciais.
Para quem: quem quer comprar, alugar, vender ou colocar o imóvel para locação.
O que está incluso: visitas acompanhadas, avaliação do imóvel e apoio na documentação e no financiamento.
Diferenciais: conhecimento da região, atendimento rápido e segurança na negociação.
Como funciona: entendemos o que procura → enviamos opções → marcamos a visita.
Preço e pagamento: valores conforme cada imóvel; não negocie preço, a equipe cuida disso.
O que NÃO dizer: não confirme disponibilidade de imóvel específico sem a equipe; propostas vão para o corretor.`,
    handoff: 'proposta de compra, contrato de locação, financiamento',
    questions: 'Procura para comprar ou alugar?\nQual região e tipo de imóvel?\nQuantos quartos e vagas precisa?\nQual faixa de valor?\nVai usar financiamento?',
    info: 'Para visitas, levar documento com foto.',
  },
  {
    id: 'academia', label: 'Academia / personal / estúdio', kind: 'outro',
    services: [svc('Aula experimental', 60, 'gratuita'), svc('Avaliação física', 45)],
    about: `O que fazemos: treinos (musculação, funcional, pilates… ajuste) com acompanhamento.
Para quem: quem quer começar a treinar, emagrecer, ganhar força ou ter mais qualidade de vida.
O que está incluso: avaliação física, treino montado para o seu objetivo e acompanhamento dos professores.
Diferenciais: turmas reduzidas, professores atentos e horários flexíveis.
Como funciona: aula experimental gratuita → avaliação → plano escolhido.
Preço e pagamento: planos mensal, trimestral e anual, apresentados na visita. Pix e cartão.
O que NÃO dizer: não prometa resultado em prazo (ex.: "perder 10 kg em um mês"); lesões e restrições vão para a equipe.`,
    handoff: 'lesão ou restrição médica, cancelamento de plano, cobrança',
    questions: 'Qual é o seu objetivo com o treino?\nJá treina ou está começando agora?\nTem alguma lesão ou restrição?\nQual horário costuma ter livre?',
    info: 'Vir com roupa de treino e garrafinha de água.',
  },
  {
    id: 'contabilidade', label: 'Contabilidade', kind: 'outro', online: true,
    services: [svc('Reunião de diagnóstico contábil', 30, 'online')],
    about: `O que fazemos: contabilidade para empresas, abertura de CNPJ, MEI e planejamento tributário.
Para quem: MEIs, pequenas e médias empresas e profissionais liberais.
O que está incluso: impostos, folha de pagamento, obrigações mensais e atendimento por WhatsApp.
Diferenciais: atendimento rápido, linguagem simples e foco em pagar menos imposto dentro da lei.
Como funciona: reunião de diagnóstico → proposta de mensalidade → migração da contabilidade sem dor de cabeça.
Preço e pagamento: a mensalidade depende do porte e é apresentada depois do diagnóstico.
O que NÃO dizer: não dê orientação fiscal específica por mensagem; prazos de impostos urgentes vão para a equipe.`,
    handoff: 'guia de imposto atrasada, malha fina, cliente atual com pendência',
    questions: 'Já tem CNPJ? Qual o tipo (MEI, Simples, outro)?\nQual é a atividade da empresa?\nQuantos funcionários tem?\nJá tem contador hoje?',
    info: 'Atendemos empresas de todo o Brasil de forma online.',
  },
]

export const templateById = (id) => AGENT_TEMPLATES.find(t => t.id === id) || null

const blank = (v) => v == null || String(v).trim() === ''
const noServices = (list) => !Array.isArray(list) || !list.some(s => !blank(s?.name))

// Campos que o modelo preenche em cada tela. mode 'empty' = só o que está vazio; 'all' = substitui.
export function templatePatch(t, target, current = {}, mode = 'empty') {
  if (!t) return {}
  const all = mode === 'all'
  const out = {}
  const put = (key, value, isEmpty = blank(current[key])) => { if (value && (all || isEmpty)) out[key] = value }
  if (target === 'whatsapp') {
    if (t.kind !== current.business_kind) put('business_kind', t.kind, blank(current.business_kind) || current.business_kind === 'outro')
    put('services', t.services.map(s => ({ ...s })), noServices(current.services))
    put('extra_info', t.about)
    put('handoff_extra', t.handoff)
    if (t.online) put('address', ONLINE)
  } else {
    put('pitch', t.about)
    put('questions', t.questions)
    put('extra_info', t.info)
  }
  return out
}

export const FIELD_LABELS = {
  business_kind: 'tipo de negócio', services: 'serviços', extra_info: 'informações', handoff_extra: 'assuntos para a equipe',
  address: 'endereço', pitch: 'sobre a empresa', questions: 'perguntas',
}
