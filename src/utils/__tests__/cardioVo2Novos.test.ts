import { describe, expect, it } from 'vitest';
import { calcAstrand, calcAstrandMets, calcQueens, runCardioCalculation } from '../cardioVo2';

describe('Queens College (degrau)', () => {
  it('fórmulas de McArdle por gênero', () => {
    expect(calcQueens(150, 'M')).toBeCloseTo(48.33, 2);
    expect(calcQueens(150, 'F')).toBeCloseTo(38.105, 2);
  });
  it('orquestra: não troca FCMáx pela FC de recuperação e usa o rótulo do protocolo', () => {
    const r = runCardioCalculation({ gender: 'M', age: 30, weight: 75, fcRest: 60, modality: 'degrau', protocol: 'queens', stepFc: 150 });
    expect(r.vo2).toBeCloseTo(48.3, 1);
    expect(r.fcMax).toBe(186); // Gellish 207 − 21
    expect(r.formulaUsed).toContain('Queens College');
  });
});

describe('Astrand-Ryhming em METs', () => {
  it('equivale ao Astrand em watts quando o VO2 do estágio é o mesmo', () => {
    // 100 W → (100·12+300)/1000 = 1,5 L/min; 75 kg → 20 ml/kg/min = 5,714 METs
    const mets = 20 / 3.5;
    expect(calcAstrandMets(mets, 140, 75, 30)).toBeCloseTo(calcAstrand(100, 140, 75, 30, 'bike'), 6);
  });
  it('mais METs na mesma FC → VO2 maior; FC maior → VO2 menor', () => {
    expect(calcAstrandMets(7, 140, 70, 30)).toBeGreaterThan(calcAstrandMets(5, 140, 70, 30));
    expect(calcAstrandMets(6, 160, 70, 30)).toBeLessThan(calcAstrandMets(6, 130, 70, 30));
  });
  it('orquestra com FC do estágio', () => {
    const r = runCardioCalculation({ gender: 'F', age: 40, weight: 65, fcRest: 65, modality: 'bike', protocol: 'astrandMets', metsLoad: 6, metsFc: 145 });
    expect(r.vo2).toBeGreaterThan(10);
    expect(r.formulaUsed).toContain('METs');
  });
});
