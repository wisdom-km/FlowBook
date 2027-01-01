import { ActionSheet } from "../components/ActionSheet";
import { useEffect, useState } from "react";
import { Alert, AppState } from "react-native";
import type { AppController } from "../../composition/appController";
import type { ReminderEdit } from "../../composition/reminders";


export function DueReminder({ controller, tick, open, refresh }: {
  controller: AppController; tick: number; open: (row: ReminderEdit) => void; refresh: () => void;
}) {

  const [item, setItem] = useState(() => controller.dueReminder());
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const check = () => setItem(controller.dueReminder());
    check();
    const change = AppState.addEventListener("change", state => {
      if (state === "active") { setLater(false); check(); }
    });
    return () => change.remove();
  }, [controller, tick]);
  if (!item || later || controller.privacyHidden() || item.workspaceId !== controller.currentWorkspace()?.id) return null;
  return <ActionSheet title={item.state==="blocked"?"通知未发出":"到期未确认"}
    detail={item.date+" "+item.time+"\n"+item.title}
    view={()=>{setLater(true);open(item);}} close={()=>setLater(true)} cancel="稍后" confirm="✓ 已知晓" apply={async()=>{
      if(busy)return;
      setBusy(true);
      try {
        const result=await controller.acknowledgeReminder(item);
        if(!result.ok)Alert.alert("提醒未更新",result.message);
        else setItem(null);
        refresh();
      } finally { setBusy(false); }
    }}/>;
}
