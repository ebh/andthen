import { Button, Menu, Paragraph, XStack, YStack } from "tamagui";

import { describePassageTime } from "../../client/logic/passageTime";
import { blockOffer, mayReport } from "../../client/logic/storyRules";
import { initialsOf } from "../../client/logic/turnSummary";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { PassageView } from "../../shared/api";
import { keepsFieldFocus, signButton } from "../shell/buttonStyles";
import { fixedTextSize } from "../shell/textStyles";
import { WriterInitials } from "./WriterInitials";

interface AuthorBarProps {
  passage: PassageView;
  myUserId: string;
  blocks: BlocksValue;
  now: number;
  onBlockChange: () => void;
  onReport: (openerId: string) => void;
  onMenuOpenChange: (open: boolean) => void;
  onClose: () => void;
}

export function AuthorBar({
  passage,
  myUserId,
  blocks,
  now,
  onBlockChange,
  onReport,
  onMenuOpenChange,
  onClose,
}: AuthorBarProps) {
  const { authorId, authorName, createdAt } = passage;
  const offer = blockOffer({
    authorId,
    authorName,
    authorDeleted: passage.authorDeleted,
    myUserId,
    blockId: blocks.blockIdFor(authorId),
  });
  const moreId = `more-on-${passage.id}`;

  return (
    <XStack
      role="group"
      aria-label="Who wrote this"
      {...keepsFieldFocus}
      theme="level2"
      bg="background"
      mx={12}
      py={12}
      pl={14}
      pr={8}
      gap={10}
      items="center"
      rounded={18}
      borderWidth={1}
      borderColor="soft"
      shadowColor="black"
      shadowOpacity={0.15}
      shadowRadius={24}
      shadowOffset={{ width: 0, height: 6 }}
    >
      <WriterInitials initials={initialsOf(authorName)} hasTurn={false} />
      <YStack flex={1}>
        <Paragraph fontSize={16} lineHeight="21px" fontWeight="600">
          {authorId === myUserId ? "You wrote this" : authorName}
        </Paragraph>
        <Paragraph fontSize={14} lineHeight="18px" color="muted">
          {describePassageTime(createdAt, now)}
        </Paragraph>
      </YStack>
      {offer.type !== "none" && (
        <Menu placement="top-end" onOpenChange={onMenuOpenChange}>
          <Menu.Trigger asChild>
            <Button {...signButton} id={moreId} aria-label={`More for ${authorName}`}>
              <Paragraph
                aria-hidden
                color="muted"
                fontSize={20}
                lineHeight="24px"
                {...fixedTextSize}
              >
                ⋯
              </Paragraph>
            </Button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              bg="background"
              borderWidth={1}
              borderColor="soft"
              rounded={14}
              p={4}
              minW={180}
            >
              <Menu.Item
                key="block"
                minH={44}
                px={14}
                py={8}
                rounded={10}
                justify="center"
                cursor="pointer"
                bg="hover:soft focus:soft"
                disabled={blocks.working !== null}
                onSelect={onBlockChange}
              >
                <Menu.ItemTitle fontSize={16} lineHeight="22px">
                  {offer.label}
                </Menu.ItemTitle>
              </Menu.Item>
              {mayReport(passage, myUserId) && (
                <Menu.Item
                  key="report"
                  minH={44}
                  px={14}
                  py={8}
                  rounded={10}
                  justify="center"
                  cursor="pointer"
                  bg="hover:soft focus:soft"
                  onSelect={() => {
                    onReport(moreId);
                  }}
                >
                  <Menu.ItemTitle fontSize={16} lineHeight="22px">
                    Report
                  </Menu.ItemTitle>
                </Menu.Item>
              )}
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      )}
      <Button {...signButton} aria-label="Close" onPress={onClose}>
        <Paragraph aria-hidden color="muted" fontSize={18} lineHeight="22px" {...fixedTextSize}>
          ✕
        </Paragraph>
      </Button>
    </XStack>
  );
}
