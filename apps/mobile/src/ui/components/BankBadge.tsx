import { StyleSheet, Text, View } from "react-native";
import { bankShort, bankToneFor } from "../tokens/bankPalette";
import { color, typeRole } from "../tokens/tokens";

interface BankBadgeProps {
  readonly bankPresetCode: string | null;
  readonly customLogoSource?: unknown;
}

export function BankBadge(props: BankBadgeProps) {
  void props.customLogoSource;
  const tone = bankToneFor(props.bankPresetCode);
  const label = bankShort(props.bankPresetCode);
  const fontSize = label.length >= 3 ? 10 : 13;
  return (
    <View style={[styles.badge, { backgroundColor: tone?.fill ?? color.inkMuted }]}>
      <Text style={[styles.label, { color: tone?.ink ?? color.surface, fontSize }]}>{label.length === 4 ? label.slice(0, 2) + "\n" + label.slice(2) : label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: "center",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  label: {
    fontWeight: typeRole.emphasis,
    paddingHorizontal: 2,
    textAlign: "center",
  },
});
