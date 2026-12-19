import {Fragment,type ReactNode} from "react";
import {TeachingFormula,TeachingText} from "./TeachingFormula.js";
import type {ContentBlock} from "../../shared/version-contracts.js";
/** ContentBlock 渲染（MVP 公共 5 类 + 领域 5 类；布局由样式层决定，spec §7.3/§10）。 */
function ContentBlockView({ block }: { block: ContentBlock }) {
  switch (block.type) {
    case "heading":
      return block.level === 1 ? <h3><TeachingText text={block.text} /></h3> : <h4><TeachingText text={block.text} /></h4>;
    case "prose":
      return (
        <>
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}><TeachingText text={paragraph} /></p>
          ))}
        </>
      );
    case "list":
      return block.ordered ? (
        <ol>
          {block.items.map((item, index) => (
            <li key={index}><TeachingText text={item} /></li>
          ))}
        </ol>
      ) : (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}><TeachingText text={item} /></li>
          ))}
        </ul>
      );
    case "callout":
      return (
        <p className={`teaching-callout teaching-callout-${block.tone}`} role="note">
          <TeachingText text={block.text} />
        </p>
      );
    case "quote":
      return (
        <blockquote>
          <TeachingText text={block.text} />
          {block.source !== undefined && <span className="muted"> —— {block.source}</span>}
        </blockquote>
      );
    case "code":
      return (
        <pre>
          <code>{block.code}</code>
        </pre>
      );
    case "table":
      return <div className="teaching-table-scroll" tabIndex={0} role="region" aria-label="教学表格"><table>
        <thead><tr>{block.headers.map((header, index) => <th key={index} scope="col"><TeachingText text={header} /></th>)}</tr></thead>
        <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((cell, col) => <td key={col}><TeachingText text={cell} /></td>)}</tr>)}</tbody>
      </table></div>;
    case "formula":
      return <TeachingFormula latex={block.latex} />;
    case "image":
      return <img src={block.assetRef} alt={block.alt} />;
    case "summary":
      return (
        <ul>
          {block.points.map((point, index) => (
            <li key={index}><TeachingText text={point} /></li>
          ))}
        </ul>
      );
    case "divider":
      return <hr />;
    case "vocabulary-grid":
      return (
        <dl>
          {block.entries.map((entry, index) => (
            <div key={index}>
              <dt>
                {entry.term}
                {entry.reading !== undefined && <span className="muted">（{entry.reading}）</span>}
              </dt>
              <dd>{entry.meaning}</dd>
            </div>
          ))}
        </dl>
      );
    case "kana-grid":
      return (
        <dl>
          {block.cells.map((cell, index) => (
            <div key={index}>
              <dt>{cell.kana}</dt>
              <dd>{cell.romaji}</dd>
            </div>
          ))}
        </dl>
      );
    case "grammar-pattern":
      return (
        <div>
          <p>
            <strong>{block.pattern}</strong>
          </p>
          <p>{block.explanation}</p>
          <ul>
            {block.examples.map((example, index) => (
              <li key={index}>{example}</li>
            ))}
          </ul>
        </div>
      );
    case "dialogue-table":
      return (
        <ul>
          {block.lines.map((line, index) => (
            <li key={index}>
              <strong>{line.speaker}：</strong>
              {line.text}
            </li>
          ))}
        </ul>
      );
    case "reading-passage":
      return (
        <section>
          {block.title !== undefined && <h4>{block.title}</h4>}
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}><TeachingText text={paragraph} /></p>
          ))}
        </section>
      );
    default:
      return null;
  }
}

/** Heading boundaries create presentation sections within an Activity, never new steps. */
export function TeachingSections({ blocks, afterBlock }: { blocks: ContentBlock[]; afterBlock?: (block: ContentBlock) => ReactNode }) {
  const groups: ContentBlock[][] = [];
  for (const block of blocks) {
    if (block.type === "heading" || groups.length === 0) groups.push([]);
    groups[groups.length - 1]!.push(block);
  }
  return <div className="teaching-sections">{groups.map(group => {
    const content = group.map(block => <Fragment key={block.blockId}><ContentBlockView block={block} />{afterBlock?.(block)}</Fragment>);
    return group.some(block => block.type !== "heading")
      ? <section className="teaching-section" key={group[0]!.blockId}>{content}</section>
      : <Fragment key={group[0]!.blockId}>{content}</Fragment>;
  })}</div>;
}

