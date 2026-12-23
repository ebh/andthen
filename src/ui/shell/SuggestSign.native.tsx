import { Host, Image } from "@expo/ui/swift-ui";
import { useTheme } from "tamagui";

export function SuggestSign() {
  const theme = useTheme();

  return (
    <Host matchContents>
      <Image systemName="lightbulb" size={20} color={theme.primary.val} />
    </Host>
  );
}
