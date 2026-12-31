// WhatsApp oficial (Cloud API da Meta): fala com o backend (server/routes/whatsappCloud.js).
// O token nunca volta para o navegador, e o servidor tira a conta do login, não do pedido.
import api from '@/services/api'

const data = (r) => r.data
export const connectWhatsAppCloud = (phoneNumberId, token, wabaId) => api.post('/whatsapp-cloud/connect', { phoneNumberId, token, wabaId }).then(data)
export const finishWhatsAppSignup = (body) => api.post('/whatsapp-cloud/signup/finish', body).then(data)
export const disconnectWhatsAppCloud = () => api.post('/whatsapp-cloud/disconnect', {}).then(data)
export const getWhatsAppCloudStatus = () => api.get('/whatsapp-cloud/status').then(data)

// Janela de 24 h do contato → { official, open, until }
export const getWindow = (phone) => api.get('/whatsapp-cloud/window', { params: { phone } }).then(data)

export const listOfficialTemplates = (fresh = false) => api.get('/whatsapp-cloud/templates', { params: fresh ? { fresh: 1 } : {} }).then((r) => r.data.templates || [])
export const createOfficialTemplate = (input) => api.post('/whatsapp-cloud/templates', input).then(data)
export const deleteOfficialTemplate = (name) => api.delete(`/whatsapp-cloud/templates/${encodeURIComponent(name)}`).then(data)
export const sendOfficialTemplate = (body) => api.post('/whatsapp-cloud/send-template', body).then(data)

export const whatsappCloudErrorMessage = (err) => err?.response?.data?.error || err?.message || 'Erro desconhecido'
