import { useEffect, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { FlowTextField } from "../components/FlowTextField";
import { SettingsSectionHeader } from "../components/SettingsGroup";
import { color, typeRole } from "../tokens/tokens";
import { useAppTheme } from "../tokens/ThemeContext";

type Preview=Extract<ReturnType<AppController["previewMainReset"]>,{ok:true}>;

export function MainResetPanel({controller,restart}:{controller:AppController;restart:(pending:boolean)=>void}){
  const theme=useAppTheme();
  const [preview,setPreview]=useState<Preview>();
  const [answer,setAnswer]=useState("");
  useEffect(()=>()=>controller.cancelMainReset(),[controller]);
  function cancel(){
    controller.cancelMainReset();
    setPreview(undefined);
    setAnswer("");
  }
  function confirm(){
    if(!preview || answer!=="RESET") return;
    Alert.alert("清空整个正式空间？","个人和公司账本将一起清空。新建账本前可从欢迎页恢复本次备份。",[
      {text:"取消",style:"cancel",onPress:cancel},
      {text:"确认清空",style:"destructive",onPress:()=>{
        const result=controller.confirmMainReset(preview.token,answer);
        if(result.ok) restart(false);
        else { cancel(); Alert.alert("清理未完成",result.message); }
      }}
    ]);
  }
  return <>
    <SettingsSectionHeader>数据管理</SettingsSectionHeader>
    <View style={{backgroundColor:theme.card,borderRadius:16,paddingHorizontal:16,paddingVertical:6}}>
      {!preview ? <Pressable accessibilityRole="button" onPress={()=>{
        const next=controller.previewMainReset();
        if(next.ok) setPreview(next);
        else Alert.alert("无法预览",next.message);
      }} style={{minHeight:48,flexDirection:"row",alignItems:"center",gap:10}}>
        <Trash2 size={18} color={color.danger}/>
        <Text style={{color:color.danger,fontWeight:typeRole.emphasis}}>清空正式空间</Text>
      </Pressable> : <View style={{gap:12,paddingVertical:10}}>
        <Text style={{color:theme.ink,fontWeight:typeRole.emphasis}}>清空个人和公司账本</Text>
        <Text style={{color:theme.ink,lineHeight:22}}>账本 {preview.books} 本 · 账户 {preview.accounts} 个 · 流水 {preview.entries} 笔
          {"\n"}订阅及周期规则 {preview.plans} 条 · 提醒 {preview.reminders} 条 · 附件 {preview.files} 件</Text>
        <Text style={{color:theme.inkMuted,lineHeight:21}}>聊天与草稿也会清空。保留测试空间、AI 设置和本机偏好。先自动创建本机账本备份，失败则停止。建议另行导出备份。</Text>
        <FlowTextField value={answer} onChangeText={setAnswer} label="输入大写 RESET 继续" placeholder="RESET"/>
        <View style={{flexDirection:"row",gap:12}}>
          <Pressable accessibilityRole="button" onPress={cancel} style={{flex:1,minHeight:46,alignItems:"center",justifyContent:"center"}}>
            <Text style={{color:theme.primary}}>取消</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={answer!=="RESET"} onPress={confirm}
            style={{flex:1,minHeight:46,alignItems:"center",justifyContent:"center",borderRadius:14,opacity:answer==="RESET"?1:0.45,backgroundColor:color.danger}}>
            <Text style={{color:color.surface,fontWeight:typeRole.emphasis}}>继续清空</Text>
          </Pressable>
        </View>
      </View>}
    </View>
  </>;
}
