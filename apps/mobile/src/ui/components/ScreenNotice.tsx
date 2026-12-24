import { StyleSheet, Text, View } from "react-native";
import { color, typeRole } from "../tokens/tokens";

export function ScreenNotice(props: { readonly title: string; readonly detail?: string; readonly requestId?: string }) {
  const body = props.requestId ? `${props.detail ?? ""} ${props.requestId}`.trim() : props.detail;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{props.title}</Text>
      {body && body.length > 0 ? <Text selectable style={styles.detail}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: 16 },
  title: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis },
  detail: { color: color.inkMuted, marginTop: 8 },
});
