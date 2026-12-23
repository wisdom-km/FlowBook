import { StyleSheet, Text, View } from "react-native";
import { BADGE_SIZE, bankMark, bankTone, color, typeRole } from "../tokens/tokens";

interface BankBadgeProps {
  readonly bankPresetCode: string | null;
}

export function BankBadge(props: BankBadgeProps) {
  return (
    <View style={[styles.badge, { backgroundColor: bankTone(props.bankPresetCode) }]}>
      <Text style={styles.mark}>{bankMark(props.bankPresetCode)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: "center",
    borderRadius: BADGE_SIZE / 2,
    height: BADGE_SIZE,
    justifyContent: "center",
    width: BADGE_SIZE,
  },
  mark: {
    color: color.surface,
    fontSize: 11,
    fontWeight: typeRole.emphasis,
  },
});
