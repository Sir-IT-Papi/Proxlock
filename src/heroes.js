// Hero names and portraits, from the community site deadlock-api.com. The artwork belongs to Valve.
const URL_LIST = 'https://api.deadlock-api.com/v1/assets/heroes?only_active=true', DAY = 86400000
let heroes = {}
const safe = u => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'deadlock-api.com' || x.hostname.endsWith('.deadlock-api.com')) ? x.href : '' } catch (e) { return '' } }
export const hero = id => heroes[id] || { name: '', img: '' }
export async function loadHeroes (store, done) {
  try { const c = JSON.parse(store.get('heroes')); if (c && c.list) { heroes = c.list; done(); if (Date.now() - c.at < DAY) return } } catch (e) {}
  try {
    const list = {}
    for (const h of await (await fetch(URL_LIST, { referrerPolicy: 'no-referrer' })).json()) {
      const i = h.images || {}
      list[h.id] = { name: String(h.name || '').slice(0, 40), img: safe(i.icon_hero_card_webp || i.icon_hero_card || i.icon_image_small_webp || i.icon_image_small) }
    }
    heroes = list; store.set('heroes', JSON.stringify({ at: Date.now(), list })); done()
  } catch (e) { console.warn('ProxLock portraits', e) }
}
