import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { FlowBottomSheet } from "./FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "./FlowButtons";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, tabularNums, typeRole, type WorkspaceKind } from "../tokens/tokens";

interface PdfPageSelectSheetProps {
  readonly visible: boolean;
  readonly kind: WorkspaceKind;
  readonly name: string;
  readonly totalPages: number;
  readonly suggestedPages: readonly number[];
  readonly selected: readonly number[];
  readonly onToggle: (page: number) => void;
  readonly onUseSuggested: () => void;
  readonly onStart: () => void;
  readonly onClose: () => void;
}

export function PdfPageSelectSheet(props: PdfPageSelectSheetProps) {
  const theme = useAppTheme();
  const pages: number[] = [];
  for (let page = 1; page <= props.totalPages; page += 1) {
    pages.push(page);
  }
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <Text style={[styles.name, { color: theme.ink }]}>{props.name}</Text>
      <Text style={[styles.note, { fontVariant: tabularNums, color: theme.inkMuted }]}>{`共 ${props.totalPages} 页，最多选择 5 页识图`}</Text>
      <SecondaryButton kind={props.kind} label="推荐页" onPress={props.onUseSuggested} />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.grid}>
        {pages.map((page) => {
          const on = props.selected.includes(page);
          return (
            <Pressable
              key={page}
              accessibilityRole="button"
              accessibilityLabel={`第 ${page} 页`}
              onPress={() => props.onToggle(page)}
              style={[styles.page, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}
            >
              <Text style={[styles.pageText, { fontVariant: tabularNums, color: on ? theme.onPrimary : theme.ink }]}>{page}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.gap} />
      <PrimaryButton kind={props.kind} label="开始识图" disabled={props.selected.length === 0} onPress={props.onStart} />
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 16, fontWeight: typeRole.emphasis },
  note: { fontSize: 13, marginBottom: 8, marginTop: 4 },
  scroll: { maxHeight: 240 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 8 },
  page: {
    alignItems: "center",
    borderRadius: radius.card,
    borderWidth: 1,
    height: MIN_TOUCH_TARGET,
    justifyContent: "center",
    width: MIN_TOUCH_TARGET,
  },
  pageText: { fontWeight: typeRole.emphasis },
  gap: { height: 8 },
});
