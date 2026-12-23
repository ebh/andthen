import { Children, isValidElement, type ReactNode } from "react";
import { Button, Paragraph, XStack, YStack } from "tamagui";

export function RowGroup({ label, children }: { label?: string; children: ReactNode }) {
  const rows = Children.toArray(children);

  return (
    <YStack
      bg="group"
      rounded={14}
      overflow="hidden"
      {...(label !== undefined && { role: "group" as const, "aria-label": label })}
    >
      {rows.map((row, index) => (
        <YStack key={isValidElement(row) ? row.key : null}>
          {index > 0 && <YStack h={1} ml={14} bg="soft" />}
          {row}
        </YStack>
      ))}
    </YStack>
  );
}

interface PressRowProps {
  label: string;
  detail?: string;
  destructive?: boolean;
  disabled?: boolean;
  end?: ReactNode;
  onPress: () => void;
}

export function PressRow({
  label,
  detail,
  destructive = false,
  disabled = false,
  end,
  onPress,
}: PressRowProps) {
  return (
    <Button
      size="xl"
      variant="quiet"
      w="100%"
      h="auto"
      minH={48}
      px={14}
      py={10}
      gap={12}
      rounded={0}
      borderWidth={0}
      justify="flex-start"
      disabled={disabled}
      onPress={onPress}
    >
      <YStack flex={1} items="flex-start">
        <Paragraph fontSize={16} lineHeight="22px" color={destructive ? "error" : "color"}>
          {label}
        </Paragraph>
        {detail !== undefined && (
          <Paragraph fontSize={14} lineHeight="19px" color="muted">
            {detail}
          </Paragraph>
        )}
      </YStack>
      {end}
    </Button>
  );
}

export function InfoRow({ children }: { children: ReactNode }) {
  return (
    <XStack minH={48} px={14} py={10} gap={12} items="center">
      {children}
    </XStack>
  );
}
