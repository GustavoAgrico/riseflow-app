// Endereço da Graph para cada token. Quem conecta pelo Login do Instagram usa
// graph.instagram.com; quem conecta pela Página do Facebook, graph.facebook.com.
// Os caminhos usados aqui (mensagens, comentários, posts, perfil) são os mesmos nos dois.
const FACEBOOK = 'https://graph.facebook.com/v24.0'
const INSTAGRAM = 'https://graph.instagram.com/v24.0'

const logins = new Set() // tokens vindos do Login do Instagram

const markLogin = (token) => { if (token) logins.add(token) }
const unmarkLogin = (token) => logins.delete(token)
const isLogin = (token) => logins.has(token)
const graphOf = (token, facebook = FACEBOOK) => (logins.has(token) ? INSTAGRAM : facebook)

module.exports = { FACEBOOK, INSTAGRAM, markLogin, unmarkLogin, isLogin, graphOf }
