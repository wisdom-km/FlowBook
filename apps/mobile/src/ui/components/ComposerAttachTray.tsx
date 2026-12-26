import { Pressable, StyleSheet, Text, View } from "react-native";
import { Camera, FileSpreadsheet, FileText, Images } from "lucide-react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, typeRole } from "../tokens/tokens";

interface ComposerAttachTrayProps {
  readonly onAlbum: () => void;
  readonly onCamera: () => void;
  readonly onImport: () => void;
  readonly onPdf: () => void;
}

export function ComposerAttachTray(props: ComposerAttachTrayProps) {
  const theme = useAppTheme();
  const tile = [styles.tile, { backgroundColor: theme.card, borderColor: theme.border }];
  return (
    <View style={[styles.tray, { backgroundColor: theme.surfaceSubtle, borderTopColor: theme.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="相册" onPress={props.onAlbum} style={styles.cell}>
        <View style={tile}><Images color={theme.ink} size={24} strokeWidth={ICON_STROKE} /></View>
        <Text style={[styles.label, { color: theme.ink }]}>相册</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="拍摄" onPress={props.onCamera} style={styles.cell}>
        <View style={tile}><Camera color={theme.ink} size={24} strokeWidth={ICON_STROKE} /></View>
        <Text style={[styles.label, { color: theme.ink }]}>拍摄</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="账单导入" onPress={props.onImport} style={styles.cell}>
        <View style={tile}><FileSpreadsheet color={theme.ink} size={24} strokeWidth={ICON_STROKE} /></View>
        <Text style={[styles.label, { color: theme.ink }]}>账单导入</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="PDF 票据" onPress={props.onPdf} style={styles.cell}>
        <View style={tile}><FileText color={theme.ink} size={24} strokeWidth={ICON_STROKE} /></View>
        <Text style={[styles.label, { color: theme.ink }]}>PDF 票据</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  cell: { alignItems: "center", flex: 1, gap: 8, minHeight: MIN_TOUCH_TARGET },
  tile: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    height: 56,
    justifyContent: "center",
    width: 56,
  },
  label: { fontSize: 12, fontWeight: typeRole.emphasis, textAlign: "center" },
});
