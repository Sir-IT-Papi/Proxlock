// Adds the lines that let Deadlock load mods to a person's own gameinfo.gi. Everything else in the file stays as it is.
const LINES = [['Game', 'citadel/addons'], ['Mod', 'citadel'], ['Write', 'citadel']]
const bare = l => l.replace(/\/\/.*$/, '').replace(/"/g, '').trim().split(/\s+/)

// Returns { state: 'ready' } when mods are already on, or { state: 'fixed', text }. Throws if the file isn't what we expect.
export function enableMods (text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/)
  const start = lines.findIndex(l => bare(l)[0].toLowerCase() === 'searchpaths' && bare(l).length === 1)
  if (!/GameInfo/i.test(text) || start < 0) throw new Error('This is not a Deadlock gameinfo.gi file.')
  let depth = 0, end = -1, opened = false
  for (let i = start + 1; i < lines.length; i++) {
    const w = bare(lines[i])[0]
    if (w === '{') { depth++; opened = true }
    if (w === '}' && --depth === 0) { end = i; break }
  }
  if (!opened || end < 0) throw new Error('The SearchPaths part of this file is damaged. In Steam, use "Verify integrity of game files" and try again.')
  const has = ([k, v]) => lines.slice(start, end).some(l => { const p = bare(l); return p[0].toLowerCase() === k.toLowerCase() && (p[1] || '').replace(/\\/g, '/').toLowerCase() === v })
  if (has(LINES[0])) return { state: 'ready' }
  const at = lines.findIndex((l, i) => i > start && i < end && bare(l)[0].toLowerCase() === 'game' && (bare(l)[1] || '').toLowerCase() === 'citadel')
  if (at < 0) throw new Error('This is not a Deadlock gameinfo.gi file.')
  const tabs = /^\s*/.exec(lines[at])[0]
  lines.splice(at, 0, ...LINES.filter(l => !has(l)).map(([k, v]) => tabs + k + '\t\t\t\t' + v))
  return { state: 'fixed', text: lines.join(eol) }
}
