import { calendarPaint } from "../tokens/themes";
import { Modal, Pressable, ScrollView, Text, View, StyleSheet } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
export function ActionSheet({title,detail,confirm,view,cancel="取消",close,apply}:{
 view?:()=>void;title:string; detail:string;confirm:string;cancel?:string;close:()=>void;apply:()=>void
}) {
 const theme=useAppTheme();
 return <Modal transparent animationType="fade" onRequestClose={close}>
  <View style={{flex:1,justifyContent:"flex-end",backgroundColor:calendarPaint.scrim}}>
   <Pressable accessibilityLabel="关闭弹窗" onPress={close} style={StyleSheet.absoluteFill}/>
   <View style={{backgroundColor:theme.card, borderTopLeftRadius:26,borderTopRightRadius:26,padding:20,paddingBottom:36,gap:16,maxHeight:"78%"}}>
    <View style={{alignSelf:"center",width:36,height:4,borderRadius:3,backgroundColor:theme.border}}/>
    <Text style={{color:theme.ink,fontSize:19,textAlign:"center",fontWeight:"700"}}>{title}</Text>
    <ScrollView style={{backgroundColor:theme.surfaceSubtle,borderRadius:16}}><Text style={{color:theme.ink,padding:16,lineHeight:24,fontSize:16}}>{detail}</Text></ScrollView>
    {view && <Pressable onPress={view}><Text style={{textAlign:"center",padding:8,color:theme.primary}}>查看事项</Text></Pressable>}
    <Pressable accessibilityRole="button" onPress={apply} style={{backgroundColor:theme.primary,borderRadius:30,padding:15}}>
     <Text style={{color:theme.onPrimary,textAlign:"center",fontSize:17}}>{confirm}</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={close} style={{padding:13}}><Text style={{color:theme.ink,textAlign:"center",fontSize:16}}>{cancel}</Text></Pressable>
   </View>
  </View>
 </Modal>;
}
