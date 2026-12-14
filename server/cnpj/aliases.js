// Como as pessoas chamam o negócio → CNAEs oficiais da Receita.
// O nome oficial raramente é o que se digita ("corretor de imóveis" é "Corretagem na compra
// e venda e avaliação de imóveis"; "dentista" é "Atividade odontológica").
// Frases sem acento, em minúsculas e sem "de/da/do"; a primeira que casar vem primeiro.
const ALIASES = [
  [['corretor imoveis', 'corretora imoveis', 'corretores imoveis', 'corretagem imoveis', 'imobiliaria', 'imobiliarias', 'imoveis', 'corretor imovel'], [6821801, 6821802, 6822600]],
  [['corretor seguros', 'corretora seguros', 'seguros', 'seguradora', 'plano saude', 'planos saude'], [6622300]],
  [['corretor', 'corretora', 'corretores'], [6821801, 6622300, 6821802]],
  [['advogado', 'advogada', 'advogados', 'advocacia', 'escritorio advocacia', 'juridico'], [6911701]],
  [['dentista', 'dentistas', 'odontologia', 'odontologica', 'odontologico', 'clinica odontologica', 'consultorio odontologico', 'ortodontia', 'implante dentario'], [8630504]],
  [['barbearia', 'barbeiro', 'barbeiros', 'salao beleza', 'cabeleireiro', 'cabeleireira', 'manicure', 'nail', 'unhas'], [9602501]],
  [['clinica estetica', 'estetica', 'esteticista', 'harmonizacao', 'depilacao', 'spa'], [9602502, 9609201]],
  [['nutricionista', 'nutricao', 'nutri'], [8650002]],
  [['psicologo', 'psicologa', 'psicologia', 'psicanalista', 'terapeuta'], [8650003]],
  [['fisioterapeuta', 'fisioterapia', 'pilates', 'rpg'], [8650004]],
  [['fonoaudiologo', 'fonoaudiologa', 'fonoaudiologia'], [8650006]],
  [['medico', 'medica', 'medicos', 'clinica medica', 'consultorio medico'],[8630503, 8630502, 8630501]],
  [['laboratorio', 'exames'], [8640202]],
  [['veterinario', 'veterinaria', 'clinica veterinaria'], [7500100]],
  [['pet shop', 'petshop', 'banho tosa', 'pet'], [4789004, 9609208]],
  [['academia', 'personal', 'personal trainer', 'crossfit', 'box crossfit', 'musculacao'], [9313100]],
  [['contador', 'contadora', 'contabilidade', 'escritorio contabilidade', 'contabil'], [6920601, 6920602]],
  [['arquiteto', 'arquiteta', 'arquitetura'], [7111100]],
  [['engenheiro', 'engenheira', 'engenharia'], [7112000]],
  [['construtora', 'construcao civil', 'construcao'], [4120400]],
  [['eletricista', 'instalacao eletrica'], [4321500]],
  [['fotografo', 'fotografa', 'fotografia'], [7420001]],
  [['agencia marketing', 'marketing digital', 'agencia publicidade', 'publicidade', 'marketing'],[7311400, 7319003, 7319099]],
  [['consultoria', 'consultor', 'consultora', 'mentoria', 'gestao empresarial'], [7020400]],
  [['software', 'desenvolvimento software', 'programador', 'sistemas', 'aplicativos', 'ti'], [6201501, 6202300, 6203100]],
  [['pizzaria', 'restaurante', 'restaurantes', 'hamburgueria', 'churrascaria', 'japones', 'sushi'], [5611201]],
  [['lanchonete', 'cafeteria', 'acaiteria', 'acai', 'sorveteria', 'cafe'], [5611203]],
  [['bar', 'bares', 'choperia'], [5611204, 5611205]],
  [['padaria', 'confeitaria', 'panificadora', 'doceria', 'bolos'], [4721102, 4721101]],
  [['buffet', 'bufe', 'festas', 'casa festas', 'eventos'], [5620102, 8230002]],
  [['hotel', 'hoteis', 'pousada', 'pousadas', 'hostel'], [5510801, 5590601]],
  [['mercado', 'supermercado', 'mercearia', 'minimercado'], [4711302, 4712100]],
  [['acougue', 'casa carnes'], [4722901]],
  [['farmacia', 'drogaria', 'manipulacao'], [4771701, 4771702]],
  [['otica', 'oticas', 'optica'], [4774100]],
  [['loja roupas', 'roupas', 'boutique', 'moda', 'vestuario'], [4781400]],
  [['calcados', 'sapataria', 'loja sapatos'], [4782201]],
  [['cosmeticos', 'perfumaria'], [4772500]],
  [['material construcao', 'materiais construcao', 'deposito construcao'], [4744099, 4744005]],
  [['oficina mecanica', 'mecanica', 'mecanico', 'oficina', 'auto center'], [4520001]],
  [['funilaria', 'lanternagem', 'pintura automotiva'], [4520002]],
  [['lava jato', 'lava rapido', 'estetica automotiva', 'lavagem carros'], [4520005]],
  [['lavanderia'], [9601701]],
  [['auto escola', 'autoescola', 'cfc'], [8599601]],
  [['escola idiomas', 'curso ingles', 'idiomas', 'ingles'], [8593700]],
  [['escola', 'colegio', 'ensino fundamental'], [8513900]],
  [['creche', 'educacao infantil', 'bercario'], [8511200]],
  [['curso', 'cursos', 'treinamento', 'treinamentos'], [8599604, 8599699]],
  [['tatuador', 'tatuagem', 'tattoo', 'estudio tatuagem', 'piercing'], [9609206]],
  [['limpeza', 'diarista', 'faxina'], [8121400, 8129000]],
  [['transportadora', 'frete', 'fretes', 'transporte carga'], [4930202, 4930201]],
  [['mudanca', 'mudancas'], [4930204]],
  [['seguranca eletronica', 'monitoramento', 'alarmes', 'cameras'], [8020001]],
  [['vigilancia', 'seguranca privada'], [8011101]],
  [['informatica', 'assistencia tecnica'], [4751201]],
  [['celular', 'celulares', 'loja celular'], [4752100]],
  [['papelaria'], [4761003]],
]

const STOP = /\b(de|da|do|das|dos|e|em|para|pra|com|a|o|as|os|no|na|nos|nas)\b/g
const norm = (s) => String(s || '').replace(STOP, ' ').replace(/\s+/g, ' ').trim()

// CNAEs pela forma popular. Recebe o texto já sem acento e em minúsculas.
function aliasCodes(folded) {
  const t = ` ${norm(folded)} `
  const out = []
  for (const [phrases, codes] of ALIASES) {
    // Frase inteira; a última palavra pode estar incompleta enquanto a pessoa digita ("corretor imo").
    if (phrases.some(p => t.includes(` ${p} `) || (t.trim().length >= 3 && ` ${p}`.startsWith(` ${t.trim()}`) && t.trim().length >= Math.min(4, p.length)))) {
      for (const c of codes) if (!out.includes(c)) out.push(c)
    }
  }
  return out
}

// Raiz da palavra para casar variações ("corretor" ↔ "corretagem", "imoveis" ↔ "imóveis").
function stem(w) {
  if (w.length <= 5) return w
  return w.slice(0, Math.max(5, w.length - 2))
}

module.exports = { ALIASES, aliasCodes, stem, norm }
