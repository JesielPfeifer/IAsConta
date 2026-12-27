import { useState, useMemo, useCallback, useEffect, type ReactNode } from 'react';
import { Banknote, ChevronDown, ReceiptText, Trash2 } from 'lucide-react';
import { useTentar } from '../hooks/useAutoRefresh';
import { api } from '../api/client';
import dayjs from 'dayjs';
import FixedIncomesCard from '../components/FixedIncomesCard';
import { useOnboarding } from '../hooks/useOnboarding';
import { Cell, Figure, PageHead, Sheet } from '../components/ui';
import 'dayjs/locale/pt-br';

dayjs.locale('pt-br');

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function calcINSS(gross: number): number {
  if (gross <= 0) return 0;
  if (gross >= 7786.02) return 861.01;
  if (gross <= 1412) return gross * 0.075;
  if (gross <= 2666.68) return 1412 * 0.075 + (gross - 1412) * 0.09;
  if (gross <= 4000.03) return 1412 * 0.075 + (2666.68 - 1412) * 0.09 + (gross - 2666.68) * 0.12;
  return 1412 * 0.075 + (2666.68 - 1412) * 0.09 + (4000.03 - 2666.68) * 0.12 + (gross - 4000.03) * 0.14;
}

function calcIRRF(base: number): number {
  if (base <= 2259.20) return 0;
  if (base <= 2826.65) return base * 0.075 - 169.44;
  if (base <= 3751.05) return base * 0.15 - 381.44;
  if (base <= 4664.68) return base * 0.225 - 662.77;
  return base * 0.275 - 896.00;
}

function inssRateLabel(gross: number): string {
  if (gross <= 0) return '';
  if (gross >= 7786.02) return 'teto';
  if (gross <= 1412) return '7,5%';
  if (gross <= 2666.68) return '9%';
  if (gross <= 4000.03) return '12%';
  return '14%';
}

function irrfRateLabel(base: number): string {
  if (base <= 2259.20) return 'isento';
  if (base <= 2826.65) return '7,5%';
  if (base <= 3751.05) return '15%';
  if (base <= 4664.68) return '22,5%';
  return '27,5%';
}

function parseNumber(input: string): number {
  if (!input || !input.trim()) return 0;
  let s = input.trim();
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    // pt-BR: milhar sem centavos ("1.000" / "1.000.000") — remove os pontos
    // antes do parseFloat, senão "1.000" viraria 1. Mesma regra do
    // FixedIncomesCard (parse decimal preservado nos demais formatos).
    s = s.replace(/\./g, '');
  }
  const parsed = parseFloat(s);
  return isNaN(parsed) ? 0 : parsed;
}

interface CustomDiscount {
  id: number;
  label: string;
  amount: string;
}

interface FixedIncomeRow {
  id: string;
  name: string;
  amount: number;
}

// Nomes aceitos como "o salário" já cadastrado na lista de rendas fixas
// (legado e atuais) — permite atualizar em vez de duplicar.
const SALARIO_NAME_REGEX = /^sal[áa]rio\s+l[íi]quido/i;

const SALARY_INCOME_NAME = 'Salário Líquido';

/** Campo de dinheiro em uma linha: nome à esquerda, valor à direita, como no holerite. */
function Money({ label, value, onChange, placeholder = '0,00' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-sm">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input !w-28 shrink-0 text-right"
      />
    </label>
  );
}

function Part({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-b border-line last:border-b-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between py-2.5 text-left">
        <span className="h-sheet whitespace-nowrap">{title}</span>
        <ChevronDown className={`h-4 w-4 text-ink-2 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="space-y-2.5 pb-4">{children}</div>}
    </div>
  );
}

export default function Salary() {
  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('salary', [
    { target: '.iasconta-salary-base', title: 'Começa pelo salário base', description: 'O INSS e o IRRF são calculados pela tabela, e o líquido aparece ao lado.' },
    { target: '.iasconta-salary-additions', title: 'Some os adicionais', description: 'Hora extra, noturno, comissão. Eles entram no bruto e mudam o imposto.' },
    { target: '.iasconta-tax-overrides', title: 'O holerite veio diferente?', description: 'Digita o INSS ou o IRRF que tá no papel. Vazio usa a tabela, zero é isento.' },
    { target: '.iasconta-fixed-incomes-add', title: 'O que entra todo mês', description: 'Põe aqui o salário de cada um e o que mais for fixo.' },
  ]);

  const [baseSalary, setBaseSalary] = useState('');
  const [trienio, setTrienio] = useState('');
  const [periculosidade, setPericulosidade] = useState('');
  const [adicionalNoturno, setAdicionalNoturno] = useState('');
  const [horaExtra, setHoraExtra] = useState('');
  const [comissao, setComissao] = useState('');
  const [outrosAdicionais, setOutrosAdicionais] = useState('');
  const [valeTransporte, setValeTransporte] = useState('');
  const [valeRefeicao, setValeRefeicao] = useState('');
  const [planoSaude, setPlanoSaude] = useState('');
  const [outrosDescontosFixos, setOutrosDescontosFixos] = useState('');
  const [inssOverride, setInssOverride] = useState('');
  const [irrfOverride, setIrrfOverride] = useState('');
  const [customDiscounts, setCustomDiscounts] = useState<CustomDiscount[]>([]);
  const [nextId, setNextId] = useState(1);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    base: true,
    // No celular começa fechado: quase todo mundo só tem o salário base.
    adicionais: window.innerWidth >= 1024,
    descontos: true,
  });

  const [registering, setRegistering] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [registerError, setRegisterError] = useState('');
  const [fixedIncomes, setFixedIncomes] = useState<FixedIncomeRow[]>([]);

  // Lista de rendas fixas já cadastradas — usada para atualizar "Salário
  // líquido" existente em vez de criar duplicatas a cada clique.
  const loadFixedIncomes = useCallback(async () => {
    try {
      const data = await api('/api/fixed-incomes');
      setFixedIncomes(Array.isArray(data) ? data : []);
    } catch {
      setFixedIncomes([]);
    }
  }, []);

  useTentar(loadFixedIncomes);
  useEffect(() => {
    loadFixedIncomes();
  }, [loadFixedIncomes]);

  const existingSalaryIncome = useMemo(
    () =>
      fixedIncomes.find((fi) => SALARIO_NAME_REGEX.test((fi.name || '').trim())),
    [fixedIncomes],
  );

  const calc = useMemo(() => {
    const base = parseNumber(baseSalary);
    const trienioVal = parseNumber(trienio);
    const periVal = parseNumber(periculosidade);
    const noturnoVal = parseNumber(adicionalNoturno);
    const heVal = parseNumber(horaExtra);
    const comissaoVal = parseNumber(comissao);
    const outrosVal = parseNumber(outrosAdicionais);

    const totalAdicionais = round2(trienioVal + periVal + noturnoVal + heVal + comissaoVal + outrosVal);
    const grossSalaryTotal = round2(base + totalAdicionais);

    const inssAuto = round2(calcINSS(grossSalaryTotal));
    const inssManual = inssOverride.trim() !== '';
    const inss = inssManual ? Math.max(0, round2(parseNumber(inssOverride))) : inssAuto;
    const irrfBase = round2(grossSalaryTotal - inss);
    const irrfAuto = round2(Math.max(0, calcIRRF(irrfBase)));
    const irrfManual = irrfOverride.trim() !== '';
    const irrf = irrfManual ? Math.max(0, round2(parseNumber(irrfOverride))) : irrfAuto;
    const vt = round2(parseNumber(valeTransporte));
    const vr = round2(parseNumber(valeRefeicao));
    const ps = round2(parseNumber(planoSaude));
    const outrosFixos = round2(parseNumber(outrosDescontosFixos));
    const customDiscountTotal = round2(
      customDiscounts.reduce((sum, d) => sum + parseNumber(d.amount), 0),
    );

    const totalDeductions = round2(inss + irrf + vt + vr + ps + outrosFixos + customDiscountTotal);
    const netSalary = round2(grossSalaryTotal - totalDeductions);

    return {
      base,
      trienioVal,
      periVal,
      noturnoVal,
      heVal,
      comissaoVal,
      outrosVal,
      totalAdicionais,
      grossSalaryTotal,
      inss,
      inssManual,
      irrf,
      irrfManual,
      irrfBase,
      vt,
      vr,
      ps,
      outrosFixos,
      customDiscountTotal,
      totalDeductions,
      netSalary,
    };
  }, [
    baseSalary,
    trienio,
    periculosidade,
    adicionalNoturno,
    horaExtra,
    comissao,
    outrosAdicionais,
    valeTransporte,
    valeRefeicao,
    planoSaude,
    outrosDescontosFixos,
    customDiscounts,
    inssOverride,
    irrfOverride,
  ]);

  const additions = [
    { name: 'Triênio', value: calc.trienioVal },
    { name: 'Periculosidade ou insalubridade', value: calc.periVal },
    { name: 'Adicional noturno', value: calc.noturnoVal },
    { name: 'Hora extra', value: calc.heVal },
    { name: 'Comissão ou bônus', value: calc.comissaoVal },
    { name: 'Outros adicionais', value: calc.outrosVal },
  ].filter((a) => a.value > 0);

  const deductions = [
    { name: 'INSS', detail: calc.inssManual ? 'informada' : inssRateLabel(calc.grossSalaryTotal), value: calc.inss },
    { name: 'IRRF', detail: calc.irrfManual ? 'informada' : irrfRateLabel(calc.irrfBase), value: calc.irrf },
    { name: 'Vale-transporte', detail: '', value: calc.vt },
    { name: 'Vale-refeição', detail: '', value: calc.vr },
    { name: 'Plano de saúde', detail: '', value: calc.ps },
    { name: 'Outros descontos', detail: '', value: calc.outrosFixos },
    ...customDiscounts.map((d) => ({
      name: d.label || 'Desconto sem nome',
      detail: '',
      value: parseNumber(d.amount),
    })),
  ].filter((d) => d.value > 0);

  function toggleSection(key: string) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function addCustomDiscount() {
    const id = nextId;
    setNextId(nextId + 1);
    setCustomDiscounts((prev) => [...prev, { id, label: '', amount: '' }]);
  }

  function removeCustomDiscount(id: number) {
    setCustomDiscounts((prev) => prev.filter((d) => d.id !== id));
  }

  function updateCustomDiscount(id: number, field: 'label' | 'amount', value: string) {
    setCustomDiscounts((prev) => prev.map((d) => (d.id === id ? { ...d, [field]: value } : d)));
  }

  async function handleRegister() {
    if (calc.netSalary <= 0 || registering) return;
    setRegistering(true);
    setRegistered(false);
    setRegisterError('');
    try {
      // Registra como RENDA FIXA (recorrente), não como transação avulsa:
      // o valor entra todo mês via "Lançar rendas no mês" (FixedIncomesCard).
      const payload = JSON.stringify({
        name: SALARY_INCOME_NAME,
        amount: calc.netSalary,
        person: 'COUPLE',
      });
      if (existingSalaryIncome) {
        await api(`/api/fixed-incomes/${existingSalaryIncome.id}`, {
          method: 'PUT',
          body: payload,
        });
      } else {
        await api('/api/fixed-incomes', {
          method: 'POST',
          body: payload,
        });
      }
      await loadFixedIncomes();
      setRegistered(true);
      setTimeout(() => setRegistered(false), 3000);
    } catch (err) {
      setRegisterError(err instanceof Error ? err.message : 'Não deu pra salvar a renda. Tenta de novo.');
    } finally {
      setRegistering(false);
    }
  }

  return (
    <div className="space-y-4">
      {onboarding}
      <PageHead title="Salário" note="Copia do holerite. O INSS e o IRRF a gente calcula pela tabela." />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(290px,1fr)_2fr] largo:grid-cols-[minmax(300px,0.8fr)_1.5fr]">
        <Sheet title="O teu holerite" Icon={Banknote} flush className="iasconta-salary-form">
          <Part title="O que tu ganha" open={openSections.base} onToggle={() => toggleSection('base')}>
            <div className="iasconta-salary-base">
              <Money label="Salário base" value={baseSalary} onChange={setBaseSalary} />
            </div>
            <Money label="Triênio" value={trienio} onChange={setTrienio} />
          </Part>

          <Part title="Adicionais" open={openSections.adicionais} onToggle={() => toggleSection('adicionais')}>
            <div className="iasconta-salary-additions">
              <Money label="Periculosidade ou insalubridade" value={periculosidade} onChange={setPericulosidade} />
            </div>
            <Money label="Adicional noturno" value={adicionalNoturno} onChange={setAdicionalNoturno} />
            <Money label="Hora extra" value={horaExtra} onChange={setHoraExtra} />
            <Money label="Comissão ou bônus" value={comissao} onChange={setComissao} />
            <Money label="Outros" value={outrosAdicionais} onChange={setOutrosAdicionais} />
          </Part>

          <Part title="Descontos" open={openSections.descontos} onToggle={() => toggleSection('descontos')}>
            <div className="space-y-3 iasconta-tax-overrides">
              <Money label="INSS" value={inssOverride} onChange={setInssOverride} placeholder="pela tabela" />
              <Money label="IRRF" value={irrfOverride} onChange={setIrrfOverride} placeholder="pela tabela" />
              <p className="help">Só mexe aqui se o holerite vier com outro valor. Se for isento, põe zero.</p>
            </div>
            <Money label="Vale-transporte" value={valeTransporte} onChange={setValeTransporte} />
            <Money label="Vale-refeição" value={valeRefeicao} onChange={setValeRefeicao} />
            <Money label="Plano de saúde" value={planoSaude} onChange={setPlanoSaude} />
            <Money label="Outros" value={outrosDescontosFixos} onChange={setOutrosDescontosFixos} />

            {customDiscounts.map((d) => (
              <div key={d.id} className="flex items-center gap-2">
                <input
                  type="text"
                  value={d.label}
                  onChange={(e) => updateCustomDiscount(d.id, 'label', e.target.value)}
                  placeholder="Sindicato"
                  aria-label="Nome do desconto"
                  className="input"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={d.amount}
                  onChange={(e) => updateCustomDiscount(d.id, 'amount', e.target.value)}
                  placeholder="0,00"
                  aria-label="Valor do desconto"
                  className="input !w-28 shrink-0 text-right"
                />
                <button type="button" onClick={() => removeCustomDiscount(d.id)} aria-label="Tirar desconto" className="icon-btn icon-btn-due shrink-0">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <button type="button" onClick={addCustomDiscount} className="link text-[15px]">Incluir outro desconto</button>
          </Part>
        </Sheet>

        <div className="min-w-0 max-lg:contents lg:space-y-4">
            <div className="cells max-lg:order-first grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr]">
              <Cell
                forte
                className="max-sm:col-span-2"
                label="Cai na conta"
                hint={calc.grossSalaryTotal > 0 ? `De cada R$ 100, ficam R$ ${((calc.netSalary / calc.grossSalaryTotal) * 100).toFixed(0)} contigo` : 'Começa pelo salário base'}
              >
                <Figure value={calc.netSalary} large />
              </Cell>
              <Cell label="Salário bruto" hint={calc.totalAdicionais > 0 ? `${formatCurrency(calc.totalAdicionais)} de adicionais` : undefined}>
                <Figure value={calc.grossSalaryTotal} />
              </Cell>
              <Cell cor="gasto" label="Descontos">
                <Figure value={calc.totalDeductions} />
              </Cell>
            </div>

          <div className="lado-a-lado">
          <Sheet title="A conta" Icon={ReceiptText} flush>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="max-sm:hidden">Alíquota</th>
                  <th className="num">Ganha</th>
                  <th className="num">Desconta</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-medium">Salário base</td>
                  <td className="max-sm:hidden" />
                  <td className="num">{formatCurrency(calc.base)}</td>
                  <td />
                </tr>
                {additions.map((row) => (
                  <tr key={`add-${row.name}`}>
                    <td className="font-medium">{row.name}</td>
                    <td className="max-sm:hidden" />
                    <td className="num">{formatCurrency(row.value)}</td>
                    <td />
                  </tr>
                ))}
                {deductions.map((row, i) => (
                  <tr key={`ded-${row.name}-${i}`}>
                    <td className="font-medium">
                      {row.name}
                      {row.detail && <span className="font-normal text-ink-2 sm:hidden"> {row.detail}</span>}
                    </td>
                    <td className="text-ink-2 max-sm:hidden">{row.detail}</td>
                    <td />
                    <td className="num">{formatCurrency(row.value)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="max-sm:hidden" />
                  <td className="num">{formatCurrency(calc.grossSalaryTotal)}</td>
                  <td className="num">{formatCurrency(calc.totalDeductions)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="strip text-[15px] text-ink-2">
              O IRRF é calculado sobre {formatCurrency(calc.irrfBase)}, que é o bruto menos o INSS.
            </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
            <button type="button" onClick={handleRegister} disabled={calc.netSalary <= 0 || registering || registered} className="btn btn-ink">
              {registered ? 'Salvo' : registering ? 'Salvando' : 'Salvar como renda fixa'}
            </button>
            {registerError ? (
              <p className="text-due">{registerError}</p>
            ) : (
              <p className="text-sm text-ink-2">
                {existingSalaryIncome ? 'Atualiza o salário que já tá nas rendas fixas.' : 'Entra na lista de rendas fixas aqui embaixo.'}
              </p>
            )}
          </div>
          </Sheet>

          <FixedIncomesCard className="iasconta-fixed-incomes" />
          </div>
        </div>
      </div>
    </div>
  );
}
