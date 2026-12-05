import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../core/api/apiClient";
import { deliveryApi } from "../../core/api/deliveryApi";
import { veloraApi } from "../../core/api/veloraApi";
import { useAuthStore } from "../../core/auth/authStore";
import { useOperationalCompanyId } from "../../core/company/useOperationalCompany";
import { Notice } from "../../shared/feedback/Notice";

/** Repartidores: el propietario los registra en cualquiera de sus sucursales; el encargado, en la suya. */
export function CouriersPage() {
  const user = useAuthStore((state) => state.user)!;
  const role = user.role as "ADMIN" | "STORE_MANAGER";
  const companyId = useOperationalCompanyId();
  const client = useQueryClient();
  const couriers = useQuery({ queryKey: ["couriers", role, companyId], queryFn: () => deliveryApi.couriers(role, companyId!), enabled: Boolean(companyId) });
  const stores = useQuery({ queryKey: ["stores", companyId], queryFn: () => veloraApi.adminStores(companyId!), enabled: Boolean(companyId) && role === "ADMIN" });
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", storeId: "", password: "" });
  const [created, setCreated] = useState<{ email: string; password: string | null } | null>(null);
  const storeId = role === "STORE_MANAGER" ? user.storeId ?? "" : form.storeId;
  const create = useMutation({
    mutationFn: () => deliveryApi.createCourier(role, { companyId: companyId!, storeId, firstName: form.firstName, lastName: form.lastName, email: form.email, ...(form.password ? { password: form.password } : {}) }),
    onSuccess: async (result) => {
      setCreated({ email: result.courier.email, password: result.initialPassword });
      setForm({ firstName: "", lastName: "", email: "", storeId: form.storeId, password: "" });
      await client.invalidateQueries({ queryKey: ["couriers", role, companyId] });
    },
  });
  const submit = (event: FormEvent) => { event.preventDefault(); create.mutate(); };
  if (!companyId) return <section className="page"><Notice kind="error">Seleccione una empresa.</Notice></section>;
  return (
    <section className="page">
      <div className="page-heading"><span className="eyebrow">ENTREGAS</span><h1>Repartidores</h1><p>Cada repartidor pertenece a una sucursal y solo ve las entregas que se le asignan. Un correo solo puede tener un rol.</p></div>
      {couriers.error instanceof ApiClientError && couriers.error.status === 402 ? <Notice kind="warning">{couriers.error.message}</Notice> : null}
      <form className="panel" onSubmit={submit}>
        <h2>Registrar repartidor</h2>
        <div className="form-grid">
          <label>Nombre<input required maxLength={80} value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} /></label>
          <label>Apellido<input required maxLength={80} value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} /></label>
          <label>Correo<input required type="email" maxLength={180} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          {role === "ADMIN" ? (
            <label>Sucursal<select required value={form.storeId} onChange={(event) => setForm({ ...form, storeId: event.target.value })}>
              <option value="">Elegir…</option>
              {(stores.data ?? []).filter((store) => store.active).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
            </select></label>
          ) : null}
          <label>Contraseña inicial (opcional)<input type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><small>Si la dejas vacía se genera una segura y se muestra una sola vez.</small></label>
        </div>
        {create.error ? <Notice kind="error">{create.error instanceof ApiClientError ? create.error.message : "No fue posible registrar al repartidor."}</Notice> : null}
        {created ? <Notice kind="success">Repartidor {created.email} registrado.{created.password ? <> Contraseña inicial: <code>{created.password}</code> (cópiala ahora; no se volverá a mostrar).</> : null}</Notice> : null}
        <div className="actions"><button className="button primary" disabled={create.isPending || !storeId}>Registrar</button></div>
      </form>
      <div className="panel">
        <h2>Equipo de reparto</h2>
        {couriers.data && couriers.data.length === 0 ? <p className="muted">Aún no hay repartidores.</p> : null}
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Repartidor</th><th scope="col">Correo</th><th scope="col">Sucursal</th><th scope="col">Estado</th><th scope="col">Entregas activas</th></tr></thead>
          <tbody>{couriers.data?.map((courier) => <tr key={courier.id}><td>{courier.firstName} {courier.lastName}</td><td>{courier.email}</td><td>{courier.storeName}</td><td>{courier.status === "ACTIVE" ? "Activo" : "Inactivo"}</td><td>{courier.activeDeliveries}</td></tr>)}</tbody>
        </table></div>
      </div>
    </section>
  );
}
