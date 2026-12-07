// Agenda → visão Semana: grade de 7 dias × horas (7h–22h). Arraste reuniões para outro
// dia/horário e tarefas para outro dia; clique num horário vazio para marcar reunião.
import React, { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { HOURS, START_HOUR, dkey, layoutDay, canMove, LOCK_REASON, moveResult } from '@lib/agendaGrid'

const ROW = 44
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const C = { bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-4)', org: '#FF6B35' }
const pad = (n) => String(n).padStart(2, '0')

export function WeekView({ days, byDate, selectedDay, onSelectDay, onMove, onNewAt, colors, mobile = false, dragId, setDragId }) {
  const scroller = useRef(null)
  const [over, setOver] = useState(null) // célula sob o arraste: "2026-12-02|10" ou "2026-12-02|dia"
  const todayKey = dkey(new Date())
  const find = (id) => { for (const k of Object.keys(byDate)) { const e = byDate[k].find((x) => x.id === id); if (e) return e } return null }
  const dragged = dragId ? find(dragId) : null

  // Abre a grade perto das 8h.
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = (8 - START_HOUR) * ROW - 6 }, [])

  const dropProps = (key, time, cellId) => ({
    onDragOver: (ev) => { if (dragged && canMove(dragged)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; if (over !== cellId) setOver(cellId) } },
    onDragLeave: () => setOver((o) => (o === cellId ? null : o)),
    onDrop: (ev) => {
      ev.preventDefault()
      setOver(null)
      const id = ev.dataTransfer.getData('text/plain') || dragId
      const e = id && find(id)
      setDragId(null)
      if (e) { const to = moveResult(e, key, time); if (to) onMove(e, to) }
    },
  })

  const chip = (e, style = {}) => {
    const tc = colors[e.type] || colors.task
    const movable = canMove(e) && !mobile
    return (
      <div key={e.id} draggable={movable} title={`${e.time ? e.time + ' · ' : ''}${e.title}${movable ? ' — arraste para remarcar' : LOCK_REASON[e.type] ? ` — ${LOCK_REASON[e.type]}` : ''}`}
        aria-label={`${e.title}${e.time ? `, ${e.time}` : ''}`}
        onDragStart={(ev) => { ev.dataTransfer.setData('text/plain', e.id); ev.dataTransfer.effectAllowed = 'move'; setDragId(e.id) }}
        onDragEnd={() => { setDragId(null); setOver(null) }}
        onClick={(ev) => { ev.stopPropagation(); onSelectDay(e.date) }}
        style={{ fontSize: 10.5, fontWeight: 600, color: '#fff', background: tc.bg, borderRadius: 5, padding: '2px 5px', overflow: 'hidden', cursor: movable ? 'grab' : 'pointer', opacity: dragId === e.id ? 0.45 : 1, pointerEvents: dragId ? 'none' : 'auto', boxSizing: 'border-box', lineHeight: 1.25, ...style }}>
        {!movable && !mobile && LOCK_REASON[e.type] && <Lock size={8} style={{ marginRight: 3, verticalAlign: 'baseline' }} />}
        {e.time && <b style={{ fontWeight: 800 }}>{e.time} </b>}{e.title}
      </div>
    )
  }

  const cols = `${mobile ? 30 : 46}px repeat(7, minmax(0, 1fr))`
  return (
    <div role="grid" aria-label="Agenda da semana">
      {/* Cabeçalho dos dias */}
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 0, borderBottom: `1px solid ${C.bd}` }}>
        <div />
        {days.map((d) => {
          const k = dkey(d), today = k === todayKey, sel = k === selectedDay
          return (
            <button key={k} type="button" onClick={() => onSelectDay(k)} aria-pressed={sel}
              style={{ background: 'none', border: 'none', padding: '6px 0', cursor: 'pointer', textAlign: 'center', color: today ? C.org : C.tx, fontFamily: 'inherit', borderBottom: sel ? `2px solid ${C.org}` : '2px solid transparent' }}>
              <div style={{ fontSize: 10.5, color: today ? C.org : C.mut, fontWeight: 700, textTransform: 'uppercase' }}>{mobile ? WD[d.getDay()][0] : WD[d.getDay()]}</div>
              <div style={{ fontSize: mobile ? 14 : 17, fontWeight: 800 }}>{d.getDate()}</div>
            </button>
          )
        })}
      </div>

      {/* Sem horário (tarefas, propostas, reuniões sem hora) */}
      <div style={{ display: 'grid', gridTemplateColumns: cols, borderBottom: `1px solid ${C.bd}` }}>
        <div style={{ fontSize: 9.5, color: C.mut, padding: '6px 4px 0 0', textAlign: 'right' }}>{mobile ? '' : 'dia todo'}</div>
        {days.map((d) => {
          const k = dkey(d), cellId = `${k}|dia`
          const { allDay } = layoutDay(byDate[k] ?? [])
          return (
            <div key={k} {...dropProps(k, null, cellId)} onClick={() => onSelectDay(k)}
              style={{ minHeight: 30, padding: 3, display: 'grid', gap: 2, alignContent: 'start', borderLeft: `1px solid ${C.bd}`, background: over === cellId ? C.org + '1F' : 'transparent', cursor: 'pointer' }}>
              {allDay.slice(0, mobile ? 2 : 3).map((e) => chip(e))}
              {allDay.length > (mobile ? 2 : 3) && <span style={{ fontSize: 9.5, color: C.mut, fontWeight: 700 }}>+{allDay.length - (mobile ? 2 : 3)}</span>}
            </div>
          )
        })}
      </div>

      {/* Horas */}
      <div ref={scroller} style={{ maxHeight: mobile ? 460 : 560, overflowY: 'auto', position: 'relative' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols }}>
          <div>
            {HOURS.map((h) => <div key={h} style={{ height: ROW, fontSize: 10, color: C.mut, textAlign: 'right', paddingRight: 5, boxSizing: 'border-box', transform: 'translateY(-6px)' }}>{h > START_HOUR ? `${pad(h)}h` : ''}</div>)}
          </div>
          {days.map((d) => {
            const k = dkey(d)
            const { timed } = layoutDay(byDate[k] ?? [])
            return (
              <div key={k} style={{ position: 'relative', borderLeft: `1px solid ${C.bd}`, background: k === todayKey ? C.org + '08' : 'transparent' }}>
                {HOURS.map((h) => {
                  const cellId = `${k}|${h}`
                  return (
                    <div key={h} {...dropProps(k, `${pad(h)}:00`, cellId)} onClick={() => onNewAt(k, `${pad(h)}:00`)} title={`Marcar reunião ${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(h)}:00`}
                      style={{ height: ROW, borderTop: `1px solid ${C.bd}`, boxSizing: 'border-box', background: over === cellId ? C.org + '26' : 'transparent', cursor: 'copy' }} />
                  )
                })}
                {timed.map((t) => chip(t.e, {
                  position: 'absolute', top: t.top * ROW + 1, height: t.height * ROW - 2,
                  left: `calc(${(t.lane / t.lanes) * 100}% + 2px)`, width: `calc(${100 / t.lanes}% - 4px)`, zIndex: 1,
                }))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default WeekView
