"use client";
import { call, useCall } from "@/client/api";
import { SettingsForm } from "@/components/SettingsForm";
import { Loading, Problem, StudentNav } from "@/components/ui";

export default function Page() {
  const { data, error, reload } = useCall("settings", {});
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return <><main className="page"><h1>Réglages</h1><SettingsForm initial={data} keys={["sendTime", "reminderTime"]} save={({ level, sendTime, reminderTime }) => call("settings.student", { ...(level && { level }), ...(sendTime && { sendTime }), ...(reminderTime && { reminderTime }) })} />
    <p className="lead">Les heures sont celles de Belgique.</p></main><StudentNav /></>;
}
