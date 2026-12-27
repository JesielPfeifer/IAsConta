import { useState } from 'react';
import { useAnnual } from '../hooks/useAnnual';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ChartNoAxesColumn, TableProperties } from 'lucide-react';
import dayjs from 'dayjs';
import { Cell, Empty, Figure, Loading, PageHead, Sheet, capitalizar, nomeDoMes } from '../components/ui';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

/** No celular a coluna não comporta o "R$" repetido em toda linha. */
function Reais({ value }: { value: number }) {
  return (
    <>
      {value < 0 && '-'}
      <span className="max-sm:hidden">R$ </span>
      {Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </>
  );
}

function getMonthLabel(month: string) {
  return nomeDoMes(month, false).substring(0, 3);
}

const currentYear = dayjs().year();
const currentMonth = dayjs().format('YYYY-MM');

export default function Annual() {
  const [year, setYear] = useState(currentYear);
  const { data, loading } = useAnnual(year);

  const years = Array.from({ length: 5 }, (_, i) => currentYear - i);

  const chartData = data?.months.map((m) => ({
    ...m,
    label: getMonthLabel(m.month),
  })) || [];

  if (loading) {
    return <Loading />;
  }

  const totals = data?.totals || { income: 0, expense: 0, balance: 0 };
  const avg = data?.avgPerMonth || { income: 0, expense: 0 };

  const comMovimento = (data?.months || []).filter((m) => m.expense > 0);
  const maisCaro = comMovimento.length > 0 ? comMovimento.reduce((a, b) => (b.expense > a.expense ? b : a)) : null;

  return (
    <div className="space-y-4">
      <PageHead title="O ano">
        <select value={year} onChange={(e) => setYear(parseInt(e.target.value, 10))} aria-label="Ano" className="input !w-auto">
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </PageHead>

      <section>
        <div className="cells grid-cols-2 lg:grid-cols-4">
          <Cell forte className="max-sm:col-span-2" cor={totals.balance < 0 ? 'atraso' : 'casa'} label={totals.balance >= 0 ? 'Sobrou no ano' : 'Faltou no ano'}>
            <Figure value={Math.abs(totals.balance)} large />
          </Cell>
          <Cell cor="entrada" label="Entrou" hint={`em média, ${formatCurrency(avg.income)} por mês`}>
            <Figure value={totals.income} />
          </Cell>
          <Cell cor="gasto" label="Saiu" hint={`em média, ${formatCurrency(avg.expense)} por mês`}>
            <Figure value={totals.expense} />
          </Cell>
          <Cell cor="gasto" className="max-sm:col-span-2" label="Mês mais caro" hint={maisCaro ? nomeDoMes(maisCaro.month, false) : undefined}>
            <Figure value={maisCaro?.expense ?? 0} />
          </Cell>
        </div>
      </section>

      <div className="lado-a-lado">
      <Sheet
        Icon={ChartNoAxesColumn}
        title="Entrou e saiu"
        note={
          <span className="flex gap-4">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#1b7a4d]" /><span>Entrou</span></span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#e8663f]" /><span>Saiu</span></span>
          </span>
        }
      >
        {chartData.length > 0 ? (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartData} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} barGap={2}>
              <CartesianGrid stroke="#e6deda" vertical={false} />
              <XAxis dataKey="label" stroke="#e6deda" tick={{ fill: '#565c65', fontSize: 13 }} tickLine={false} />
              <YAxis
                width={48}
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#565c65', fontSize: 13 }}
                tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR')} mil` : String(v))}
              />
              <Tooltip
                cursor={{ fill: '#f2edea' }}
                contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #e6deda', borderRadius: 16, color: '#20242a' }}
                itemStyle={{ color: '#20242a' }}
                formatter={(val: number, name: string) => [formatCurrency(val), name]}
                labelFormatter={(label: string) => {
                  const month = chartData.find((d) => d.label === label);
                  return month ? nomeDoMes(month.month) : label;
                }}
              />
              <Bar dataKey="income" name="Entrou" fill="#1b7a4d" radius={[6, 6, 2, 2]} maxBarSize={20} />
              <Bar dataKey="expense" name="Saiu" fill="#e8663f" radius={[6, 6, 2, 2]} maxBarSize={20} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <Empty>Nenhum lançamento em {year}.</Empty>
        )}
      </Sheet>

      {chartData.length > 0 && (
        <Sheet title="Mês a mês" Icon={TableProperties} note={<span className="sm:hidden">em R$</span>} flush>
          <table className="ledger ledger-justa">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="num">Entrou</th>
                <th className="num">Saiu</th>
                <th className="num">Sobrou</th>
              </tr>
            </thead>
            <tbody>
              {(data?.months || []).map((m) => (
                <tr key={m.month} className={m.month === currentMonth ? 'font-semibold' : ''}>
                  <td className="font-medium">
                    <span className="sm:hidden">{capitalizar(getMonthLabel(m.month))}</span>
                    <span className="max-sm:hidden">{capitalizar(nomeDoMes(m.month, false))}</span>
                  </td>
                  <td className="num text-paid"><Reais value={m.income} /></td>
                  <td className="num text-[#8a2b0d]"><Reais value={m.expense} /></td>
                  <td className={`num font-semibold ${m.balance < 0 ? 'text-due' : ''}`}><Reais value={m.balance} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num"><Reais value={totals.income} /></td>
                <td className="num"><Reais value={totals.expense} /></td>
                <td className={`num ${totals.balance < 0 ? 'text-due' : ''}`}><Reais value={totals.balance} /></td>
              </tr>
            </tfoot>
          </table>
        </Sheet>
      )}
      </div>
    </div>
  );
}
