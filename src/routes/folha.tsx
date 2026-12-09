import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/folha")({
  head: () => ({
    meta: [
      { title: "Consulta de folha — ControlGrama" },
      { name: "description", content: "Consulta individual de folha de pagamento." },
    ],
  }),
  component: PublicPayrollPage,
});

type AttendanceRow = {
  id: string;
  date: string;
  status: "presente" | "falta" | "falta_justificada" | "atestado";
  work_fraction: number;
  daily_amount: number | null;
  paid_at: string | null;
};
type Period = { id: string; label: string; cycle: string; start_date: string; end_date: string; pay_date: string; status: string };
type Payment = { period_id: string; worked_days: number; gross_amount: number; advance_amount: number; status: string; paid_at: string | null; method: string | null };
type Advance = { id: string; date: string; amount: number; deducted_amount: number; status: string; notes: string | null };
type Allowance = { id: string; date: string; amount: number; method: string; paid_at: string; notes: string | null };
type Bonus = { id: string; week_start: string; week_end: string; amount: number; status: string; paid_at: string | null; method: string | null };
type PayrollData = {
  worker: { full_name: string; employment_type: string; status: string; daily_rate: number | null };
  attendance: AttendanceRow[];
  payment_periods: Period[];
  payments: Payment[];
  advances: Advance[];
  allowances: Allowance[];
  bonuses: Bonus[];
};

const money = (value: number) =>
  Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateLabel = (value: string) => {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
};
const monthLabel = (value: string) => {
  const [year, month] = value.split("-");
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};
const cpfDigits = (value: string) => value.replace(/\D/g, "").slice(0, 11);

function PublicPayrollPage() {
  const [cpf, setCpf] = useState("");
  const [data, setData] = useState<PayrollData | null>(null);
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const months = useMemo(() => {
    const values = new Set((data?.attendance ?? []).map((row) => row.date.slice(0, 7)));
    values.add(new Date().toISOString().slice(0, 7));
    return [...values].sort().reverse();
  }, [data]);

  const selectedRows = useMemo(
    () => (data?.attendance ?? []).filter((row) => row.date.startsWith(month)),
    [data, month],
  );
  const monthAdvances = useMemo(
    () => (data?.advances ?? []).filter((row) => row.date.startsWith(month)),
    [data, month],
  );
  const monthAllowances = useMemo(
    () => (data?.allowances ?? []).filter((row) => row.date.startsWith(month)),
    [data, month],
  );
  const monthBonuses = useMemo(
    () => (data?.bonuses ?? []).filter((row) => row.week_start.startsWith(month)),
    [data, month],
  );

  const attendanceAmount = (row: AttendanceRow) => {
    const fraction = Number(row.work_fraction ?? 1);
    const rate = Number(data?.worker.daily_rate ?? 0);
    const custom = row.daily_amount == null ? NaN : Number(row.daily_amount);
    const staleFullDay = fraction === 0.5 && Number.isFinite(custom) && Math.abs(custom - rate) < 0.005;
    return Number.isFinite(custom) && !staleFullDay ? custom : rate * fraction;
  };

  const isPaid = (row: AttendanceRow) => {
    if (row.paid_at) return true;
    const periodIds = (data?.payment_periods ?? [])
      .filter((period) => row.date >= period.start_date && row.date <= period.end_date)
      .map((period) => period.id);
    return (data?.payments ?? []).some((payment) => periodIds.includes(payment.period_id) && payment.status === "pago");
  };

  const workedRows = selectedRows.filter((row) => row.status === "presente");
  const unpaidRows = workedRows.filter((row) => !isPaid(row));
  const openGross = unpaidRows.reduce((sum, row) => sum + attendanceAmount(row), 0);
  const bonusOpen = monthBonuses.filter((row) => row.status === "bonificado").reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const advanceBalance = monthAdvances
    .filter((row) => row.status !== "descontado")
    .reduce((sum, row) => sum + Math.max(0, Number(row.amount) - Number(row.deducted_amount || 0)), 0);
  const grossOpen = openGross + bonusOpen;
  const netOpen = Math.max(0, Math.round((grossOpen - Math.min(grossOpen, advanceBalance)) * 100) / 100);
  const allowanceTotal = monthAllowances.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const workedDays = workedRows.reduce((sum, row) => sum + Number(row.work_fraction ?? 1), 0);

  async function searchPayroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setData(null);
    if (cpfDigits(cpf).length !== 11) {
      setError("Digite os 11 números do CPF.");
      return;
    }
    setBusy(true);
    try {
      const { data: result, error: invokeError } = await supabase.functions.invoke("public-payroll", {
        body: { cpf: cpfDigits(cpf) },
      });
      if (invokeError) throw invokeError;
      if (result?.error) throw new Error(result.error);
      const payroll = result as PayrollData;
      setData(payroll);
      const firstMonth = [...new Set((payroll.attendance ?? []).map((row) => row.date.slice(0, 7)))].sort().reverse()[0];
      setMonth(firstMonth ?? new Date().toISOString().slice(0, 7));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível consultar a folha. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
      <div className="mx-auto w-full max-w-2xl">
        <header className="mb-6 text-center">
          <img src="/controlgrama-mark.svg" alt="ControlGrama" className="mx-auto mb-3 h-14 w-14" />
          <p className="text-xs font-bold tracking-[0.2em] text-emerald-700">CONTROLGRAMA</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Consulta de folha</h1>
          <p className="mt-2 text-sm text-slate-500">Consulte seus dias trabalhados, vales e pagamentos.</p>
        </header>

        {!data ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <form onSubmit={searchPayroll} className="space-y-4">
              <label className="block">
                <span className="mb-2 block text-sm font-semibold">CPF do diarista</span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  value={cpf}
                  onChange={(event) => setCpf(cpfDigits(event.target.value))}
                  placeholder="Digite os 11 números do CPF"
                  maxLength={11}
                  className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
              <button disabled={busy} className="flex h-12 w-full items-center justify-center rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white disabled:opacity-60">
                {busy ? "Consultando..." : "Consultar minha folha"}
              </button>
            </form>
            <p className="mt-4 text-xs leading-5 text-slate-500">
              A consulta é somente para visualização. Por segurança, não compartilhe seu CPF.
            </p>
          </section>
        ) : (
          <>
            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Diarista</p>
                  <h2 className="mt-1 text-xl font-bold">{data.worker.full_name}</h2>
                  <p className="mt-1 text-sm text-slate-500">Diária base: {money(Number(data.worker.daily_rate || 0))}</p>
                </div>
                <button onClick={() => { setData(null); setCpf(""); setError(""); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">
                  Sair da consulta
                </button>
              </div>
              <label className="mt-5 block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">Mês da folha</span>
                <select value={month} onChange={(event) => setMonth(event.target.value)} className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm capitalize">
                  {months.map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}
                </select>
              </label>
            </section>

            <section className="mb-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-500">Dias trabalhados</p>
                <p className="mt-1 text-2xl font-bold">{workedDays.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-500">Saldo em aberto</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{money(netOpen)}</p>
              </div>
            </section>

            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold">Resumo do mês</h3>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Diárias em aberto</dt><dd className="font-semibold">{money(openGross)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Bônus de meta em aberto</dt><dd className="font-semibold">{money(bonusOpen)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Vales a descontar</dt><dd className="font-semibold text-red-600">− {money(advanceBalance)}</dd></div>
                <div className="flex justify-between gap-3 border-t border-slate-100 pt-2"><dt className="font-bold">Líquido em aberto</dt><dd className="font-bold text-emerald-700">{money(netOpen)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Ajuda de custo já registrada</dt><dd className="font-semibold">{money(allowanceTotal)}</dd></div>
              </dl>
              <p className="mt-3 text-[11px] leading-5 text-slate-400">A ajuda de custo é exibida separadamente e não é somada novamente às diárias.</p>
            </section>

            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold">Dias e lançamentos</h3>
              <div className="mt-3 divide-y divide-slate-100">
                {selectedRows.length ? selectedRows.map((row) => {
                  const statusText = row.status === "presente" ? (isPaid(row) ? "Paga" : "Em aberto") : row.status === "falta" ? "Falta" : row.status === "falta_justificada" ? "Falta justificada" : "Atestado";
                  const amount = row.status === "presente" ? attendanceAmount(row) : 0;
                  return <div key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div><p className="font-semibold">{dateLabel(row.date)}</p><p className="text-xs text-slate-500">{row.status === "presente" ? (Number(row.work_fraction) === 0.5 ? "Meia diária" : "Diária integral") : statusText}</p></div>
                    <div className="text-right"><p className="font-semibold">{amount ? money(amount) : "—"}</p><p className={`text-xs ${row.status !== "presente" ? "text-red-600" : isPaid(row) ? "text-emerald-700" : "text-amber-700"}`}>{statusText}</p></div>
                  </div>;
                }) : <p className="py-4 text-sm text-slate-500">Nenhum ponto lançado neste mês.</p>}
              </div>
            </section>

            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold">Vales e descontos</h3>
              <div className="mt-3 divide-y divide-slate-100">
                {monthAdvances.length ? monthAdvances.map((row) => <div key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div><p className="font-semibold">{dateLabel(row.date)}</p><p className="text-xs text-slate-500">{row.notes || "Vale/adiantamento"}</p></div>
                  <div className="text-right"><p className="font-semibold text-red-600">− {money(Number(row.amount))}</p><p className="text-xs text-slate-500">{row.status === "descontado" ? "Descontado" : row.status === "parcial" ? `Parcial · falta descontar ${money(Math.max(0, Number(row.amount)-Number(row.deducted_amount||0)))}` : "A descontar"}</p></div>
                </div>) : <p className="py-4 text-sm text-slate-500">Nenhum vale lançado neste mês.</p>}
              </div>
            </section>

            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold">Ajuda de custo</h3>
              <div className="mt-3 divide-y divide-slate-100">
                {monthAllowances.length ? monthAllowances.map((row) => <div key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div><p className="font-semibold">{dateLabel(row.date)}</p><p className="text-xs text-slate-500">Ajuda de custo · {row.method.toUpperCase()}</p></div>
                  <p className="font-semibold">{money(Number(row.amount))}</p>
                </div>) : <p className="py-4 text-sm text-slate-500">Nenhuma ajuda de custo registrada neste mês.</p>}
              </div>
            </section>

            <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold">Pagamentos e bônus</h3>
              <div className="mt-3 divide-y divide-slate-100">
                {(data.payment_periods ?? []).filter((period) => period.start_date.slice(0, 7) <= month && period.end_date.slice(0, 7) >= month)
                  .map((period) => {
                    const payment = data.payments.find((item) => item.period_id === period.id);
                    if (!payment) return null;
                    return <div key={period.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <div><p className="font-semibold">{period.label}</p><p className="text-xs text-slate-500">{dateLabel(period.start_date)} a {dateLabel(period.end_date)} · vencimento {dateLabel(period.pay_date)}</p></div>
                      <div className="text-right"><p className="font-semibold">{money(Number(payment.gross_amount)-Number(payment.advance_amount||0))}</p><p className={`text-xs ${payment.status === "pago" ? "text-emerald-700" : "text-amber-700"}`}>{payment.status === "pago" ? `Pago em ${dateLabel(payment.paid_at || "")}` : "Aguardando pagamento"}</p></div>
                    </div>;
                  })}
                {monthBonuses.map((bonus) => <div key={bonus.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div><p className="font-semibold">Bônus de meta · {dateLabel(bonus.week_start)}</p><p className="text-xs text-slate-500">{dateLabel(bonus.week_start)} a {dateLabel(bonus.week_end)}</p></div>
                  <div className="text-right"><p className="font-semibold">{money(Number(bonus.amount))}</p><p className="text-xs text-slate-500">{bonus.status === "bonificado" ? "Em aberto" : bonus.status === "pago" ? "Pago" : "Dispensado"}</p></div>
                </div>)}
              </div>
            </section>
            <p className="pb-6 text-center text-xs leading-5 text-slate-400">Consulta somente para visualização · ControlGrama</p>
          </>
        )}
      </div>
    </main>
  );
}
