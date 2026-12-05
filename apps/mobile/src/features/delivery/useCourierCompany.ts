import { useEffect } from "react";
import { create } from "zustand";
import type { CompanyResponse } from "@velora/contracts";
import { deliveryApi } from "@/core/api/deliveryApi";
import { useNetworkStore } from "@/core/network/networkStore";
import { readSetting, saveSetting } from "@/core/offline/mobileDb";

const SETTING = "courier-company";
const useCourierCompanyStore = create<{ company: CompanyResponse | null; set: (company: CompanyResponse | null) => void }>((set) => ({ company: null, set: (company) => set({ company }) }));

/** Empresa de la sucursal del repartidor (marca y tema); copia local para abrir sin red. */
export async function loadCourierCompany(online: boolean): Promise<CompanyResponse | null> {
  if (online) {
    try {
      const company = await deliveryApi.courierCompany();
      await saveSetting(SETTING, JSON.stringify(company));
      useCourierCompanyStore.getState().set(company);
      return company;
    } catch { /* sin red: copia local */ }
  }
  const stored = await readSetting(SETTING);
  const company = stored ? JSON.parse(stored) as CompanyResponse : null;
  useCourierCompanyStore.getState().set(company);
  return company;
}

export function useCourierCompany(): CompanyResponse | null {
  const company = useCourierCompanyStore((state) => state.company);
  const online = useNetworkStore((state) => state.isConnected);
  useEffect(() => { if (!company) void loadCourierCompany(online); }, [company, online]);
  return company;
}

/** Ya cargada (sin disparar la carga): la usa el tema activo. */
export function useLoadedCourierCompany(): CompanyResponse | null {
  return useCourierCompanyStore((state) => state.company);
}
