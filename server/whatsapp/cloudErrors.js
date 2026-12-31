// Erros da API oficial do WhatsApp em português. `fatal` = problema da conta (não adianta
// insistir com o próximo contato): a campanha para em vez de queimar a lista inteira.
const KNOWN = {
  0: ['A Meta recusou o acesso. Conecte o WhatsApp oficial de novo em Integrações.', 'TOKEN', true],
  10: ['O app da Meta não tem permissão para enviar mensagens por este número.', 'PERMISSION', true],
  190: ['O acesso à Meta venceu ou foi revogado. Conecte o WhatsApp oficial de novo em Integrações.', 'TOKEN', true],
  200: ['O app da Meta não tem permissão para esta conta do WhatsApp.', 'PERMISSION', true],
  368: ['A Meta bloqueou temporariamente este número por violar as regras.', 'BLOCKED', true],
  130403: ['Este contato bloqueou o seu número.', 'RECIPIENT'],
  130429: ['Muitos envios ao mesmo tempo. Tente de novo em instantes.', 'RATE'],
  130472: ['A Meta não entregou esta mensagem de marketing para este contato (teste interno da Meta).', 'MARKETING_LIMIT'],
  130497: ['A Meta não deixa este número enviar para o país deste contato.', 'RECIPIENT'],
  131026: ['Não entregue: o número não tem WhatsApp ou usa uma versão antiga do aplicativo.', 'RECIPIENT'],
  131031: ['A Meta bloqueou esta conta do WhatsApp. Veja o motivo no WhatsApp Manager.', 'BLOCKED', true],
  131042: ['Falta uma forma de pagamento válida na conta da Meta. Cadastre o cartão no WhatsApp Manager.', 'PAYMENT', true],
  131045: ['O número ainda não terminou o registro na Meta.', 'NUMBER', true],
  131047: ['Passaram mais de 24 h da última mensagem do cliente. Pela regra da Meta, agora só dá para enviar um modelo aprovado.', 'WINDOW_CLOSED'],
  131048: ['A Meta limitou os envios deste número porque muitas mensagens foram marcadas como spam.', 'SPAM', true],
  131049: ['A Meta segurou esta mensagem de marketing para não cansar o contato. Espere pelo menos 24 h antes de tentar de novo.', 'MARKETING_LIMIT'],
  131050: ['Este contato escolheu não receber mensagens de marketing.', 'MARKETING_LIMIT'],
  131052: ['Não deu para baixar o arquivo recebido.', 'MEDIA'],
  131053: ['A Meta não aceitou este arquivo. Confira o formato e o tamanho.', 'MEDIA'],
  131056: ['Muitas mensagens seguidas para o mesmo contato. Espere um pouco.', 'RATE'],
  132000: ['O modelo pede uma quantidade diferente de campos.', 'TEMPLATE', true],
  132001: ['Este modelo não existe ou ainda não foi aprovado pela Meta.', 'TEMPLATE', true],
  132007: ['O modelo fere as regras de conteúdo da Meta.', 'TEMPLATE', true],
  132012: ['Um campo do modelo está em formato inválido.', 'TEMPLATE'],
  132015: ['A Meta pausou este modelo por baixa qualidade (muitos bloqueios ou denúncias).', 'TEMPLATE', true],
  132016: ['A Meta desativou este modelo de vez. Crie outro.', 'TEMPLATE', true],
  2388023: ['Um modelo com este nome foi apagado há pouco. Use outro nome.', 'TEMPLATE_NAME'],
  2388024: ['Já existe um modelo com este nome. Escolha outro.', 'TEMPLATE_NAME'],
  2388293: ['Há campos demais para pouco texto. Escreva mais ou use menos campos.', 'TEMPLATE_TEXT'],
  2388299: ['O texto não pode começar nem terminar com um campo.', 'TEMPLATE_TEXT'],
}

// Código da Meta (número) → { message, code, fatal }.
function describe(num, fallback = '') {
  const hit = KNOWN[Number(num)]
  if (hit && num !== undefined && num !== null) return { message: hit[0], code: hit[1], fatal: Boolean(hit[2]) }
  return { message: fallback ? `A Meta recusou: ${String(fallback).slice(0, 220)}` : 'A Meta recusou o envio.', code: 'META', fatal: false }
}

// Erro do axios → Error pronto para mostrar. O subcódigo explica melhor que o código quando existe.
function toError(err) {
  const g = err?.response?.data?.error
  if (!g) {
    const net = ['ECONNABORTED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET'].includes(err?.code)
    return Object.assign(new Error(net ? 'A Meta não respondeu a tempo. Tente de novo.' : (err?.message || 'Falha ao falar com a Meta.')), { code: 'NETWORK', status: 502, fatal: false })
  }
  const num = KNOWN[g.error_subcode] ? g.error_subcode : g.code
  const d = describe(num, g.error_user_msg || g.error_data?.details || g.message)
  return Object.assign(new Error(d.message), { code: d.code, fatal: d.fatal, metaCode: Number(num) || null, status: 400 })
}

// Erro que chega no webhook de status (statuses[].errors[0]).
const fromStatus = (e = {}) => describe(e.code, e.error_data?.details || e.title || e.message)

module.exports = { describe, toError, fromStatus }
