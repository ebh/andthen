import { Button, Menu, Text } from "tamagui";

import type { BlockAction } from "../../client/logic/blocks";
import { isKeyboardFocus } from "../../client/platform/platformKeyboardFocus";
import type { BlockOffer } from "../../client/logic/storyRules";

interface AuthorMenuProps {
  name: string;
  offer: BlockOffer;
  /** True while any Block or Unblock is out or its list is reloading. */
  busy: boolean;
  /** Called when the user picks the Block or Unblock item. */
  onBlockChange: (action: BlockAction) => void;
  highlighted: boolean;
  pinned: boolean;
  /** Whether the device has a pointer that hovers; touch devices fire emulated hovers on tap. */
  hoverable: boolean;
  onPreview: (on: boolean) => void;
  onTogglePin: () => void;
}

/** An author's name; pressing it opens a menu to pin their highlight and to block or unblock them. */
export function AuthorMenu({
  name,
  offer,
  busy,
  onBlockChange,
  highlighted,
  pinned,
  hoverable,
  onPreview,
  onTogglePin,
}: AuthorMenuProps) {
  const preview = (on: boolean) =>
    hoverable
      ? () => {
          onPreview(on);
        }
      : undefined;

  return (
    <Menu>
      <Menu.Trigger asChild>
        <Button
          size="xl"
          px="0"
          variant="quiet"
          onMouseEnter={preview(true)}
          onMouseLeave={preview(false)}
          onFocus={(event) => {
            // A press also focuses the button; only keyboard focus previews, or the menu would
            // open with the highlight already on and its first toggle would switch it off.
            if (isKeyboardFocus(event)) {
              onPreview(true);
            }
          }}
          onBlur={() => {
            onPreview(false);
          }}
        >
          <Button.Text textDecorationLine={highlighted ? "underline" : "none"}>{name}</Button.Text>
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          theme="level2"
          bg="background"
          borderWidth={1}
          borderColor="border-color"
          rounded="lg"
          p="2"
        >
          <Menu.CheckboxItem
            key="pin"
            {...itemStyle}
            checked={pinned}
            onCheckedChange={onTogglePin}
          >
            <Menu.ItemIndicator>
              <Text aria-hidden>✓</Text>
            </Menu.ItemIndicator>
            <Menu.ItemTitle>Highlight passages</Menu.ItemTitle>
          </Menu.CheckboxItem>
          {offer.type !== "none" && (
            <Menu.Item
              key="block"
              {...itemStyle}
              disabled={busy}
              onSelect={() => {
                onBlockChange(offer.type);
              }}
            >
              <Menu.ItemTitle>{offer.label}</Menu.ItemTitle>
            </Menu.Item>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  );
}

// Menu items are direct children of `Menu.Content`: the native menu finds them by name, and a
// wrapper component around one would be dropped, leaving the menu empty. Each item also takes a
// `key`: the native menu reads it as the item's id, and without one React warns that two children
// share the key `null`.
const itemStyle = {
  flexDirection: "row",
  items: "center",
  gap: "2",
  px: "3",
  py: "2",
  rounded: "md",
  cursor: "pointer",
  bg: "hover:highlight focus:highlight",
  outlineColor: "focus:primary",
  outlineWidth: "focus:2",
  outlineStyle: "focus:solid",
} as const;
