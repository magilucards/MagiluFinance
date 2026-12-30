-- MagiluFinance · 2026-12-30 · Pagos: cuándo, cuánto y en qué cuenta se cobra cada recibo y cada financiación
--
-- Se amplían las dos tablas que ya usa el Plan (no se duplica nada):
--   debts           + charge_day (día del mes), account_id (cuenta donde se cobra),
--                     total_installments (nº total de cuotas) y first_payment_date (fecha de la 1.ª cuota).
--                     Con esos dos últimos la app calcula sola cuántas cuotas van pagadas y la barra de progreso.
--   fixed_expenses  + charge_day, account_id, periodicity (mensual…anual), next_date (próximo cargo, para los
--                     que no son mensuales) y charge_amount (importe de cada recibo si no coincide con el mensual).
-- Solo salen en el calendario de pagos los que tienen día de cobro. El cálculo está en pagos-calc.js.
-- Vuelta atrás: alter table … drop column … (las columnas nuevas no las usa nada más).

alter table public.debts
  add column if not exists charge_day int check (charge_day between 1 and 31),
  add column if not exists account_id uuid references public.accounts(id) on delete set null,
  add column if not exists total_installments int check (total_installments between 1 and 600),
  add column if not exists first_payment_date date;
alter table public.fixed_expenses
  add column if not exists charge_day int check (charge_day between 1 and 31),
  add column if not exists account_id uuid references public.accounts(id) on delete set null,
  add column if not exists periodicity text not null default 'mensual' check (periodicity in ('mensual','bimestral','trimestral','semestral','anual')),
  add column if not exists next_date date,
  add column if not exists charge_amount numeric(12,2) check (charge_amount >= 0);
