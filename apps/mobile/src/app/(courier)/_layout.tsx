import { useEffect } from "react";
import { Redirect, Stack } from "expo-router";
import { useAuthStore } from "@/core/auth/authStore";
import { useNetworkStore } from "@/core/network/networkStore";
import { loadCourierCompany } from "@/features/delivery/useCourierCompany";
import { Loading } from "@/shared/ui";

/** Grupo del repartidor (rol COURIER): carga la empresa de su sucursal para el tema por tienda. */
export default function CourierLayout() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const online = useNetworkStore((state) => state.isConnected);
  useEffect(() => {
    if (status === "authenticated" && user?.role === "COURIER") void loadCourierCompany(online);
  }, [status, user, online]);
  if (status === "checking") return <Loading label="Validando sesión…" />;
  if (status !== "authenticated" || !user) return <Redirect href={"/login" as never} />;
  if (user.role !== "COURIER") return <Redirect href={"/" as never} />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
