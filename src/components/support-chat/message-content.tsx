import NextLink from "next/link";
import { Fragment, type ReactNode } from "react";

import { isAppLocale } from "@/i18n/routing";
import { Link as LocaleLink } from "@/i18n/navigation";

/**
 * Renders assistant (and user) text as React nodes — never as HTML. The model's
 * output is untrusted, so the only structure recognised is what can be built
 * from plain strings: paragraphs and line breaks, `-` / `*` / `•` bullet lists,
 * `**bold**`, and links for `http(s)` URLs, email addresses and site paths
 * (`/en/book`, `/orders`). Everything else is text, escaped by React.
 */

/**
 * One alternation, so a match is classified by which group it filled:
 * 1. an absolute http(s) URL;
 * 2. an email address;
 * 3. a site path — must start a word (start of text, whitespace or `(`) and a
 *    letter must follow the slash, so `24/7` and `and/or` stay text.
 */
const TOKEN_PATTERN =
  /(https?:\/\/[^\s<>"']+)|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})|((?:^|(?<=[\s(]))\/[A-Za-z][\w\-./?=&#%]*)/g;

/** Sentence punctuation that ends up glued to the end of a link. */
const TRAILING_PUNCTUATION = /[.,;:!?)\]'"]+$/;

const LINK_CLASS =
  "font-medium break-words text-accent underline underline-offset-2 hover:text-accent-hover";

function splitTrailing(raw: string): [string, string] {
  const trailing = TRAILING_PUNCTUATION.exec(raw)?.[0] ?? "";
  return [raw.slice(0, raw.length - trailing.length), trailing];
}

function SitePathLink({ path }: { path: string }) {
  // Already prefixed (`/en/book`): link as-is. Unprefixed (`/book`): let
  // next-intl add the reader's locale.
  const firstSegment = path.split(/[/?#]/)[1];
  if (isAppLocale(firstSegment)) {
    return (
      <NextLink href={path} className={LINK_CLASS}>
        {path}
      </NextLink>
    );
  }
  return (
    <LocaleLink href={path} className={LINK_CLASS}>
      {path}
    </LocaleLink>
  );
}

function linkify(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;

  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const [whole, url, email, path] = match;
    const start = match.index ?? 0;
    const [target, trailing] = splitTrailing(whole);
    if (!target || target === "/") continue;

    nodes.push(text.slice(last, start));
    const key = `${keyPrefix}-${start}`;
    if (url) {
      nodes.push(
        <a
          key={key}
          href={target}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK_CLASS}
        >
          {target}
        </a>,
      );
    } else if (email) {
      nodes.push(
        <a key={key} href={`mailto:${target}`} className={LINK_CLASS}>
          {target}
        </a>,
      );
    } else if (path) {
      nodes.push(<SitePathLink key={key} path={target} />);
    }
    nodes.push(trailing);
    last = start + whole.length;
  }

  nodes.push(text.slice(last));
  return nodes.filter((node) => node !== "");
}

/** `**bold**` spans, then links inside each piece. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).flatMap((part, index): ReactNode[] => {
    const inner = linkify(part, `${keyPrefix}-${index}`);
    return index % 2 === 1
      ? [
          <strong key={`${keyPrefix}-b${index}`} className="font-semibold">
            {inner}
          </strong>,
        ]
      : inner;
  });
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

type Block =
  { kind: "paragraph"; lines: string[] } | { kind: "list"; items: string[] };

function toBlocks(content: string): Block[] {
  const blocks: Block[] = [];
  for (const line of content.replace(/\r\n/g, "\n").split("\n")) {
    const previous = blocks.at(-1);
    if (line.trim() === "") {
      // A blank line closes the current block.
      if (
        previous &&
        !(previous.kind === "paragraph" && !previous.lines.length)
      )
        blocks.push({ kind: "paragraph", lines: [] });
      continue;
    }
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      // A blank line between two bullets does not split the list.
      const beforeBlank = blocks.at(-2);
      if (
        previous?.kind === "paragraph" &&
        !previous.lines.length &&
        beforeBlank?.kind === "list"
      ) {
        blocks.pop();
        beforeBlank.items.push(item);
      } else if (previous?.kind === "list") previous.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
      continue;
    }
    // Markdown headings: keep the words, drop the hashes.
    const text = line.replace(/^\s*#{1,6}\s+/, "");
    if (previous?.kind === "paragraph") previous.lines.push(text);
    else blocks.push({ kind: "paragraph", lines: [text] });
  }
  return blocks.filter(
    (block) => block.kind === "list" || block.lines.length > 0,
  );
}

export function MessageContent({ content }: { content: string }) {
  const blocks = toBlocks(content);
  return (
    <div className="flex flex-col gap-2 break-words">
      {blocks.map((block, blockIndex) =>
        block.kind === "list" ? (
          <ul key={blockIndex} className="flex list-disc flex-col gap-1 pl-5">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                {renderInline(item, `${blockIndex}-${itemIndex}`)}
              </li>
            ))}
          </ul>
        ) : (
          <p key={blockIndex}>
            {block.lines.map((line, lineIndex) => (
              <Fragment key={lineIndex}>
                {lineIndex > 0 ? <br /> : null}
                {renderInline(line, `${blockIndex}-${lineIndex}`)}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </div>
  );
}
