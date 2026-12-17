import { describe, it, expect } from 'vitest'
import { esc, csvCell } from './exportUtils'

describe('exportações', () => {
  it('nome de lead com HTML vira texto no relatório', () => {
    expect(esc('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;')
    expect(esc(0)).toBe('0'); expect(esc(null)).toBe('')
  })
  it('fórmula não roda no Excel; telefone e número seguem iguais', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`)
    expect(csvCell('@SUM(1)')).toBe("'@SUM(1)")
    expect(csvCell('-cmd|x')).toBe("'-cmd|x")
    expect(csvCell('+55 (43) 99999-0000')).toBe('+55 (43) 99999-0000')
    expect(csvCell('-10,50')).toBe('"-10,50"')
    expect(csvCell(12)).toBe(12)
  })
})
