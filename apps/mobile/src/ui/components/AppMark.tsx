import Svg, { Path, Rect } from "react-native-svg";
import { calendarPaint } from "../tokens/themes";

export function AppMark(props: { readonly size?: number }) {
  const size = props.size ?? 24;
  return (
    <Svg width={size} height={size} viewBox="0 0 108 108">
      <Rect width="108" height="108" fill={calendarPaint.logoGround} />
      <Rect x="22" y="22" width="64" height="64" rx="10" fill={calendarPaint.logoInk} />
      <Rect x="38" y="39" width="32" height="6.5" rx="3.25" fill={calendarPaint.logoPaper} />
      <Rect x="38" y="53" width="18" height="6.5" rx="3.25" fill={calendarPaint.logoPaper} />
      <Path d="M68 50 Q69.4 58.6 78 60 Q69.4 61.4 68 70 Q66.6 61.4 58 60 Q66.6 58.6 68 50 Z" fill={calendarPaint.logoPaper} />
    </Svg>
  );
}
