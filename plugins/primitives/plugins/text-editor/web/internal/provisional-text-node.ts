import {
  DecoratorNode,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread,
} from "lexical";

type SerializedProvisionalTextNode = Spread<
  { text: string },
  SerializedLexicalNode
>;

/**
 * Text drawn in the field that is not part of it yet: the words a dictation
 * engine has heard but not settled. A decorator, so the caret never enters it
 * and typing never lands in it; never part of the value — the serializer and
 * the caret mapping skip it (`markdown.ts`). Its text is its text content, so
 * the placeholder hides while it shows.
 */
export class ProvisionalTextNode extends DecoratorNode<string> {
  __text: string;

  static override getType(): string {
    return "provisional-text";
  }

  static override clone(node: ProvisionalTextNode): ProvisionalTextNode {
    return new ProvisionalTextNode(node.__text, node.__key);
  }

  static override importJSON(
    json: SerializedProvisionalTextNode,
  ): ProvisionalTextNode {
    return new ProvisionalTextNode(json.text);
  }

  constructor(text = "", key?: NodeKey) {
    super(key);
    this.__text = text;
  }

  override exportJSON(): SerializedProvisionalTextNode {
    return { ...super.exportJSON(), text: this.getLatest().__text };
  }

  override createDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "text-faint-foreground italic select-none";
    return span;
  }

  override updateDOM(): false {
    return false;
  }

  override isInline(): true {
    return true;
  }

  override isKeyboardSelectable(): false {
    return false;
  }

  override getTextContent(): string {
    return this.getLatest().__text;
  }

  setText(text: string): void {
    this.getWritable().__text = text;
  }

  override decorate(): string {
    return this.__text;
  }
}

export function $isProvisionalTextNode(
  node: LexicalNode | null | undefined,
): node is ProvisionalTextNode {
  return node instanceof ProvisionalTextNode;
}
