import { Button } from "tamagui";

/** Opens the page's settings. On the web it sits at the top right of the page. */
export function SettingsButton({ onPress }: { onPress: () => void }) {
  return (
    <Button size="md" variant="quiet" aria-label="Settings" onPress={onPress}>
      ⚙
    </Button>
  );
}
