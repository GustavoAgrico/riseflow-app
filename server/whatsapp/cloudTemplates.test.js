import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const t = require('./cloudTemplates')
const { variants, toSend } = require('./phone')
const base = { name: 'Volta de Cliente!', category: 'marketing', body: 'Olá, {{nome}}! Temos uma condição nova para a {{empresa}} nesta semana.' }

describe('criar modelo', () => {
  it('monta o corpo da Meta com exemplos, rodapé e botões', () => {
    expect(t.build({ ...base, header: 'Novidade', footer: 'Responda SAIR para não receber', replies: ['Quero saber', ''], linkText: 'Ver site', linkUrl: 'https://rise.com' })).toEqual({
      name: 'volta_de_cliente', language: 'pt_BR', category: 'MARKETING', parameter_format: 'named',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Novidade' },
        { type: 'BODY', text: base.body, example: { body_text_named_params: [{ param_name: 'nome', example: 'Maria' }, { param_name: 'empresa', example: 'Padaria Central' }] } },
        { type: 'FOOTER', text: 'Responda SAIR para não receber' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Quero saber' }, { type: 'URL', text: 'Ver site', url: 'https://rise.com' }] },
      ],
    })
  })
  it.each([
    [{ body: '{{nome}}, temos novidades para você nesta semana' }, /começar nem terminar/],
    [{ body: 'Temos novidades para você nesta semana, {{nome}}.' }, /começar nem terminar/],
    [{ body: 'Olá {{nome}} {{empresa}} temos novidades para você' }, /entre um campo e outro/],
    [{ body: 'Oi {{nome}}, ok' }, /campos demais/],
    [{ body: 'Olá {nome}, temos novidades para você hoje' }, /escrito errado/],
    [{ body: 'Olá, o valor é {{valor}} para fechar hoje' }, /exemplo para o campo \{\{valor\}\}/],
    [{ category: 'AUTHENTICATION' }, /categoria/],
    [{ replies: ['Sim', 'sim'] }, /diferentes/],
    [{ linkText: 'Ver', linkUrl: 'http://rise.com' }, /https/],
    [{ footer: 'x'.repeat(61) }, /60 caracteres/],
  ])('barra antes de enviar: %j', (change, error) => expect(() => t.build({ ...base, ...change })).toThrow(error))
})

describe('usar modelo', () => {
  const old = t.parse({ name: 'aviso', status: 'APPROVED', language: 'pt_BR', category: 'UTILITY', components: [{ type: 'BODY', text: 'Oi {{1}}, seu pedido {{2}} saiu.' }] })
  it('aceita os antigos com número e só envia com tudo preenchido', () => {
    const v = t.contactValues(old, { name: 'Bia' })
    expect(t.missingVars(old, v)).toEqual(['2'])
    const full = t.contactValues(old, { name: 'Bia', company: 'Doce Lar' }, { 2: 'da {{empresa}}\n nº 10' })
    expect(t.sendComponents(old, full)).toEqual([{ type: 'body', parameters: [{ type: 'text', text: 'Bia' }, { type: 'text', text: 'da Doce Lar nº 10' }] }])
    expect(t.render(old, full)).toBe('Oi Bia, seu pedido da Doce Lar nº 10 saiu.')
  })
  it('marca o que o CRM não envia e traduz a recusa', () => {
    expect(t.parse({ status: 'APPROVED', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'x' }] })).toMatchObject({ usable: false, unsupported: expect.stringContaining('imagem') })
    expect(t.parse({ status: 'REJECTED', rejected_reason: 'PROMOTIONAL', components: [{ type: 'BODY', text: 'x' }] })).toMatchObject({ usable: false, statusLabel: 'Recusado', reason: expect.stringContaining('propaganda') })
  })
})

it('telefone: com e sem 55, com e sem o 9', () => {
  expect(toSend('(43) 99999-8888')).toBe('5543999998888')
  expect(variants('5543999998888').sort()).toEqual(['4399998888', '43999998888', '554399998888', '5543999998888'].sort())
  expect(variants('554333330000')).toEqual(['554333330000', '4333330000'])
  expect(variants('14155550000123')).toEqual(['14155550000123'])
})
