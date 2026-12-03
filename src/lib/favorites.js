// Favoritos: atalhos fixos da pessoa (páginas, clientes, empresas, projetos).
// Funções puras — o ProfileContext guarda a lista e salva em /api/me/favorites.

export const FAV_MAX = 30
export const FAV_TYPES = ['page', 'client', 'company', 'project']
// Ícone (nome do lucide) por tipo; páginas usam o ícone do próprio menu.
export const FAV_ICON = { client: 'ContactRound', company: 'Building2', project: 'FolderKanban', page: 'Star' }
export const FAV_HINT = { page: 'Página', client: 'Cliente', company: 'Empresa', project: 'Projeto' }

export const favKey = (f) => `${f?.type}:${f?.id}`
export const isFav = (list, type, id) => (list || []).some(f => f.type === type && String(f.id) === String(id))

// Liga/desliga. Novos entram no fim; a lista para em FAV_MAX.
export function toggleFav(list, item) {
  const cur = list || []
  if (isFav(cur, item.type, item.id)) return cur.filter(f => !(f.type === item.type && String(f.id) === String(item.id)))
  if (cur.length >= FAV_MAX) return cur
  return [...cur, { type: item.type, id: String(item.id), label: item.label || String(item.id), path: item.path }]
}

export function moveFav(list, index, dir) {
  const to = index + dir
  if (!list || index < 0 || index >= list.length || to < 0 || to >= list.length) return list
  const out = [...list]
  ;[out[index], out[to]] = [out[to], out[index]]
  return out
}

export const pageFav = (item) => ({ type: 'page', id: item.path, label: item.label, path: item.path })
export const clientFav = (c) => ({ type: 'client', id: c.id, label: c.name || c.phone || 'Cliente', path: `/crm?abrir=${encodeURIComponent(c.id)}` })
export const companyFav = (c) => ({ type: 'company', id: c.id, label: c.name || 'Empresa', path: `/empresas?abrir=${encodeURIComponent(c.id)}` })

// Ícone de um favorito: página usa o ícone do item do menu (se ainda existir).
export function favIcon(f, navItems = []) {
  if (f.type === 'page') return navItems.find(i => i.path === f.path)?.icon || 'Star'
  return FAV_ICON[f.type] || 'Star'
}

// Páginas que o cargo não abre mais somem da lista (sem apagar o favorito salvo).
export const visibleFavs = (list, canAccess = () => true) =>
  (list || []).filter(f => canAccess(String(f.path || '').split('?')[0]))
