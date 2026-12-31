import { it, expect } from 'vitest'
import { missing, preview, varsOf } from './waTemplates'
import { readSignupEvent } from '@pages/WhatsAppSignup'

it('modelo: prévia e campos que faltam', () => {
  const tpl = { vars: ['nome', 'dia', '1'] }
  expect(missing(tpl, {})).toEqual(['dia'])
  expect(missing(tpl, { dia: 'sexta' })).toEqual([])
  expect(varsOf('Oi {{nome}}, {{ dia }} {{nome}}')).toEqual(['nome', 'dia'])
  expect(preview('Oi {{nome}}, {{dia}}')).toBe('Oi {{nome}}, {{dia}}')
  expect(preview('Oi {{nome}} da {{x}}', { x: '{{empresa}}' }, { name: 'Bia', company: 'Doce Lar' })).toBe('Oi Bia da Doce Lar')
})

it('conexão pela Meta: só aceita aviso vindo do facebook.com', () => {
  const data = JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', data: { phone_number_id: '1', messaging_account_ids: ['9'] } })
  expect(readSignupEvent({ origin: 'https://www.facebook.com', data })).toEqual({ done: { phoneNumberId: '1', wabaId: '9', coexist: true } })
  for (const origin of ['https://facebook.com.golpe.io', 'http://www.facebook.com', 'https://xfacebook.com', 'null']) expect(readSignupEvent({ origin, data })).toBeNull()
  expect(readSignupEvent({ origin: 'https://www.facebook.com', data: '{"type":"WA_EMBEDDED_SIGNUP","event":"CANCEL","data":{}}' })).toEqual({ cancelled: true })
})
