import Svg, { Path, Rect } from "react-native-svg";
import { useAppTheme } from "../tokens/ThemeContext";

export function AppMark(props: { readonly size?: number }) {
  const theme = useAppTheme();
  const size = props.size ?? 24;
  return (
    <Svg width={size} height={size} viewBox="0 0 108 108">
      <Rect width="108" height="108" rx="24" fill={theme.primary} />
      <Path d="M35 32 H73 A4 4 0 0 1 77 36 V38 A4 4 0 0 1 73 42 H45 V72 A4 4 0 0 1 41 76 H39 A4 4 0 0 1 35 72 Z" fill={theme.onPrimary} />
      <Rect x="49" y="49" width="21" height="9" rx="4.5" fill={theme.wash} />
      <Path d="M70 61 Q71.2 68.8 79 70 Q71.2 71.2 70 79 Q68.8 71.2 61 70 Q68.8 68.8 70 61 Z" fill={theme.onPrimary} />
    </Svg>
  );
}
