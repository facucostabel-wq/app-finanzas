-- Cierre de las tarjetas de crédito: día de cierre habitual, fecha real de cada mes y
-- cuotas ubicadas en el resumen que les corresponde.
--
-- * Cada tarjeta puede tener un día de cierre habitual (cuentas.dia_cierre).
-- * En el cierre de mes se confirma o corrige la fecha real de ese mes (cierres_tarjeta).
-- * Las compras en un pago siguen contando el día de la compra. Las cuotas, en cambio,
--   van con la fecha de cierre del resumen en el que entran: si comprás antes del cierre,
--   la cuota 1 va en ese resumen; si comprás después, en el siguiente. Cuando cambia el día
--   habitual o una fecha real, las cuotas de esa tarjeta se reacomodan solas.
-- * Sin día de cierre cargado, todo queda como antes (cuota 1 el día de la compra).
-- Se puede ejecutar más de una vez.

alter table public.cuentas add column if not exists dia_cierre smallint check (dia_cierre between 1 and 31);

create table if not exists public.cierres_tarjeta (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  cuenta_id uuid not null references public.cuentas (id) on delete cascade,
  -- Primer día del mes del resumen.
  mes date not null check (extract(day from mes) = 1),
  fecha date not null,
  unique (cuenta_id, mes),
  -- La fecha real cae en ese mes o, como mucho, unos días antes o después.
  check (fecha between mes - 10 and (mes + interval '1 month' + interval '9 days')::date)
);

alter table public.cierres_tarjeta enable row level security;
drop policy if exists "cierres_tarjeta: los míos" on public.cierres_tarjeta;
create policy "cierres_tarjeta: los míos" on public.cierres_tarjeta for all to authenticated
  using (usuario_id = (select auth.uid()))
  with check (
    usuario_id = (select auth.uid())
    and exists (
      select 1 from public.cuentas c
       where c.id = cuenta_id and c.usuario_id = (select auth.uid()) and c.tipo = 'tarjeta'
    )
  );

-- Fecha de cierre de una tarjeta en un mes: la real si se cargó; si no, el día habitual
-- (si el mes es más corto, el último día). Null si la tarjeta no tiene ninguna de las dos.
create or replace function public.fecha_cierre_tarjeta(p_cuenta uuid, p_mes date)
returns date language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select ct.fecha from public.cierres_tarjeta ct
      where ct.cuenta_id = p_cuenta and ct.mes = date_trunc('month', p_mes)::date),
    (select make_date(
              extract(year from p_mes)::int,
              extract(month from p_mes)::int,
              least(c.dia_cierre, extract(day from (date_trunc('month', p_mes) + interval '1 month - 1 day'))::int)
            )
       from public.cuentas c where c.id = p_cuenta and c.dia_cierre is not null)
  );
$$;
revoke all on function public.fecha_cierre_tarjeta(uuid, date) from public, anon;
grant execute on function public.fecha_cierre_tarjeta(uuid, date) to authenticated;

-- Fecha de la cuota n de una compra: el cierre del resumen que le toca.
create or replace function public.fecha_cuota(p_cuenta uuid, p_fecha date, p_n int)
returns date language plpgsql stable security definer set search_path = '' as $$
declare
  mes_base date := date_trunc('month', p_fecha)::date;
  cierre date := public.fecha_cierre_tarjeta(p_cuenta, mes_base);
  resultado date;
begin
  if cierre is null then
    return (p_fecha + make_interval(months => p_n - 1))::date; -- sin cierre: como antes
  end if;
  -- Comprado después del cierre de su mes: entra en el resumen siguiente.
  if p_fecha > cierre then
    mes_base := (mes_base + interval '1 month')::date;
  end if;
  resultado := public.fecha_cierre_tarjeta(p_cuenta, (mes_base + make_interval(months => p_n - 1))::date);
  return coalesce(resultado, (p_fecha + make_interval(months => p_n - 1))::date);
end;
$$;
revoke all on function public.fecha_cuota(uuid, date, int) from public, anon;

-- Las cuotas se generan con esa fecha.
create or replace function public.generar_cuotas()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  valor numeric(14, 2) := round(new.monto_total / new.cuotas, 2);
  i int;
begin
  delete from public.movimientos where compra_id = new.id;
  for i in 1..new.cuotas loop
    insert into public.movimientos (
      usuario_id, fecha, tipo, monto, moneda, categoria_id, cuenta_id, nota, compra_id, cuota_n
    ) values (
      new.usuario_id,
      public.fecha_cuota(new.cuenta_id, new.fecha, i),
      'gasto',
      case when i = new.cuotas then new.monto_total - valor * (new.cuotas - 1) else valor end,
      new.moneda,
      new.categoria_id,
      new.cuenta_id,
      new.nota,
      new.id,
      i
    );
  end loop;
  return new;
end;
$$;

-- Reacomoda las cuotas de una tarjeta (sin borrarlas: conservan sus etiquetas y su id).
create or replace function public.reubicar_cuotas(p_cuenta uuid)
returns void language sql security definer set search_path = '' as $$
  update public.movimientos m
     set fecha = public.fecha_cuota(c.cuenta_id, c.fecha, m.cuota_n)
    from public.compras_cuotas c
   where m.compra_id = c.id
     and c.cuenta_id = p_cuenta
     and m.fecha is distinct from public.fecha_cuota(c.cuenta_id, c.fecha, m.cuota_n);
$$;
revoke all on function public.reubicar_cuotas(uuid) from public, anon, authenticated;

create or replace function public.al_cambiar_cierre_tarjeta()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'cuentas' then
    if new.tipo = 'tarjeta' and new.dia_cierre is distinct from old.dia_cierre then
      perform public.reubicar_cuotas(new.id);
    end if;
    return new;
  end if;
  perform public.reubicar_cuotas(coalesce(new.cuenta_id, old.cuenta_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists reubicar_por_dia_cierre on public.cuentas;
create trigger reubicar_por_dia_cierre
  after update of dia_cierre on public.cuentas
  for each row execute function public.al_cambiar_cierre_tarjeta();

drop trigger if exists reubicar_por_cierre_real on public.cierres_tarjeta;
create trigger reubicar_por_cierre_real
  after insert or update or delete on public.cierres_tarjeta
  for each row execute function public.al_cambiar_cierre_tarjeta();

-- Si ya tenías días de cierre cargados (no debería), acomoda todo ahora.
select public.reubicar_cuotas(id) from public.cuentas where tipo = 'tarjeta' and dia_cierre is not null;
