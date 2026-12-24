import { StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { typeRole } from "../tokens/tokens";

export function ScreenNotice(props: { readonly title: string; readonly detail?: string; readonly requestId?: string }) {
  const theme = useAppTheme();
  const body = props.requestId ? `${props.detail ?? ""} ${props.requestId}`.trim() : props.detail;
  return (
    <View style={styles.box}>
      <Text style={[styles.title, { color: theme.ink }]}>{props.title}</Text>
      {body && body.length > 0 ? <Text selectable style={[styles.detail, { color: theme.inkMuted }]}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: 16 },
  title: { fontSize: 18, fontWeight: typeRole.emphasis },
  detail: { marginTop: 8 },
});
