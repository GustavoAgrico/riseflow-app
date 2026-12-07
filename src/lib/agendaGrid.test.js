import { describe, it, expect } from 'vitest'
import { weekDays, dkey, weekLabel, canMove, moveResult, moveRequest, applyMove, sameSlot, layoutDay, movedText, addDays } from './agendaGrid'

describe('semana', () => {
  it('domingo a sábado e rótulo', () => {
    const days = weekDays(new Date(2026, 11, 2)) // qua 02/12/2026
    expect(days.map(dkey)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weekLabel(days)).toBe('29 de nov. – 5 de dez. 2026')
    expect(weekLabel(weekDays(new Date(2026, 11, 9)))).toBe('6 – 12 de dez. 2026')
    expect(weekLabel(weekDays(new Date(2026, 11, 30)))).toBe('27/12/2026 – 2/01/2027')
    expect(dkey(addDays(new Date(2026, 11, 31), 1))).toBe('2027-01-01')
  })
})

describe('arrastar', () => {
  const meet = { id: 'm42', type: 'meeting', date: '2026-12-02', time: '10:00' }
  const task = { id: 't7', type: 'task', date: '2026-12-02', time: null }

  it('só reunião e tarefa se movem', () => {
    expect(canMove(meet)).toBe(true)
    expect(canMove(task)).toBe(true)
    expect(canMove({ type: 'schedule' })).toBe(false)
    expect(moveResult({ type: 'proposal' }, '2026-12-03')).toBeNull()
  })

  it('mês mantém a hora; semana troca; tarefa só muda a data', () => {
    expect(moveResult(meet, '2026-12-04')).toEqual({ date: '2026-12-04', time: '10:00' })
    expect(moveResult(meet, '2026-12-04', '15:00')).toEqual({ date: '2026-12-04', time: '15:00' })
    expect(moveResult(meet, '2026-12-04', null)).toEqual({ date: '2026-12-04', time: null })
    expect(moveResult(task, '2026-12-05', '09:00')).toEqual({ date: '2026-12-05', time: null })
  })

  it('pedido ao servidor sem o prefixo do id', () => {
    expect(moveRequest(meet, { date: '2026-12-04', time: '15:00' })).toEqual({ url: '/meetings/42', body: { date: '2026-12-04', time: '15:00' } })
    expect(moveRequest(task, { date: '2026-12-05', time: null })).toEqual({ url: '/clients/tasks/7', body: { due_date: '2026-12-05' } })
  })

  it('atualiza a lista, detecta mesmo lugar e escreve o aviso', () => {
    const list = applyMove([meet, task], 'm42', { date: '2026-12-04', time: '15:00' })
    expect(list[0]).toMatchObject({ date: '2026-12-04', time: '15:00' })
    expect(list[1]).toBe(task)
    expect(sameSlot(meet, { date: '2026-12-02', time: '10:00' })).toBe(true)
    expect(movedText(meet, { date: '2026-12-04', time: '15:00' })).toBe('Reunião movida para sex. 04/12 às 15:00.')
    expect(movedText(task, { date: '2026-12-05', time: null })).toBe('Tarefa movida para sáb. 05/12.')
  })
})

describe('grade do dia', () => {
  it('posiciona por hora, encosta fora do horário e separa sem horário', () => {
    const { allDay, timed } = layoutDay([
      { id: 'a', type: 'meeting', time: '09:30', duration: 30 },
      { id: 'b', type: 'task', time: null },
      { id: 'c', type: 'meeting', time: '06:00', duration: 60 },
      { id: 'd', type: 'meeting', time: '23:00' },
    ])
    expect(allDay.map((e) => e.id)).toEqual(['b'])
    const by = Object.fromEntries(timed.map((t) => [t.e.id, t]))
    expect(by.a).toMatchObject({ top: 2.5, height: 0.5 })
    expect(by.c.top).toBe(0)
    expect(by.d.top).toBeCloseTo(14.75)
  })

  it('sobrepostos ficam lado a lado', () => {
    const { timed } = layoutDay([
      { id: 'a', type: 'meeting', time: '10:00', duration: 60 },
      { id: 'b', type: 'meeting', time: '10:30', duration: 60 },
      { id: 'c', type: 'meeting', time: '12:00', duration: 30 },
    ])
    const by = Object.fromEntries(timed.map((t) => [t.e.id, t]))
    expect([by.a.lane, by.a.lanes, by.b.lane, by.b.lanes]).toEqual([0, 2, 1, 2])
    expect([by.c.lane, by.c.lanes]).toEqual([0, 1])
  })
})
