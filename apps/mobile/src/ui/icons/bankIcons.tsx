import { Circle, Path, Svg } from "react-native-svg";
import { bankToneFor } from "../tokens/bankPalette";
import { bankMarkPaths } from "./bankMarks";
import { BADGE_SIZE, color } from "../tokens/tokens";

interface BankGlyphProps {
  readonly code: string | null;
}

export function BankGlyph(props: BankGlyphProps) {
  const tone = bankToneFor(props.code);
  const fill = tone?.fill ?? color.inkMuted;
  const ink = tone?.ink ?? color.surface;
  const paths = bankMarkPaths(props.code);
  return (
    <Svg width={BADGE_SIZE} height={BADGE_SIZE} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={16} fill={fill} />
      {paths.map((d, index) => (
        <Path
          key={`${props.code ?? "plain"}-${index}`}
          d={d}
          stroke={ink}
          strokeWidth={1.8}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}
