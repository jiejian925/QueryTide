import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowUp, ChevronDown, LayoutDashboard, MessageSquareText, X } from "lucide-react";
import { titles } from "./view";
import { setLook, useLook } from "./look";
import { models, nameOf, why } from "./model";
import type { Model } from "./model";

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 42 42" aria-hidden="true">
      <path d="M3 12L21 2l18 10-18 10Z" fill="#30cbae" />
      <path d="M3 12l18 10v18L3 30Z" fill="#00897b" />
      <path d="M21 22l18-10v18L21 40Z" fill="#00a78f" />
      <path d="M12 17L30 7l.1 11-9 5v10L12 28Z" fill="#d0fff0" />
    </svg>
  );
}
type Option = [value: string, text: string];
/** A native select under its own text, so a sentence can hold it and phones open their usual list. */
export function Pick({
  text,
  label,
  value,
  options,
  onPick,
}: {
  text: string;
  label: string;
  value: string;
  options: Option[];
  onPick: (v: string) => void;
}) {
  return (
    <label className="pick">
      <span>{text}</span>
      <ChevronDown aria-hidden="true" />
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Seg({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string;
  options: Option[];
  onPick: (v: any) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => onPick(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}
/** `locked` keeps the dialog open while its work runs. */
export function Dialog({
  title,
  wide,
  locked,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  locked?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Closing before React removes the element is what makes the browser return focus to the opener.
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"drawer" + (wide ? " wide" : "")}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) onClose();
      }}
    >
      <div className="inside">
        <div className="spread">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon" disabled={locked} onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export type ModelChoice = {
  value: Model;
  set: (v: Model) => void;
  /** What the server says about each model. */
  states?: Record<string, any>;
};
/** The model a typed question goes to. Both think at High, which nobody can change. */
export function ModelMenu({ value, set, states, open, toggle }: ModelChoice & { open: boolean; toggle: (open: boolean) => void }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pointer = useRef(false);
  const close = () => {
    toggle(false);
    button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const at = (which: string) => box.current?.querySelector<HTMLElement>("input" + which);
    (at(":checked:enabled") || at(":enabled"))?.focus();
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      className="model"
      ref={box}
      onBlur={(e) => {
        if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) toggle(false);
      }}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <button
        type="button"
        ref={button}
        aria-label={"Model: " + nameOf(value) + ", thinking High"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => toggle(!open)}
      >
        {nameOf(value)}
        <i>High</i>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div
          id={id}
          className="models"
          onPointerDown={() => void (pointer.current = true)}
          onKeyDown={(e) => {
            pointer.current = false;
            // Enter would send the question of the form around this menu.
            if (e.key === "Enter") {
              e.preventDefault();
              close();
            }
          }}
        >
          <div role="radiogroup" aria-label="Model">
            {models.map((m) => {
              const reason = why(states?.[m.id]);
              return (
                <label key={m.id}>
                  <input
                    type="radio"
                    name={id}
                    value={m.id}
                    checked={m.id === value}
                    disabled={!!reason}
                    onChange={() => {
                      set(m.id);
                      // Arrow keys also change the choice, and there the menu stays open to move on.
                      if (pointer.current) close();
                    }}
                  />
                  <b>{m.name}</b>
                  <em>{m.tag}</em>
                  <span>{reason || m.text}</span>
                </label>
              );
            })}
          </div>
          <p>
            Thinking <b>High</b>
          </p>
        </div>
      )}
    </div>
  );
}
export type AskProps = {
  placeholder: string;
  examples: string[];
  note?: string;
  busy: boolean;
  text: string;
  setText: (v: string) => void;
  ask: (v: string) => void;
  example: (v: string) => void;
  /** Absent in the local edition, which has one provider. */
  model?: ModelChoice;
};
export function Ask({ placeholder, examples, note, busy, text, setText, ask, example, model }: AskProps) {
  const [open, O] = useState(false);
  const [choosing, C] = useState(false);
  const [at, A] = useState(-1);
  const id = useId();
  const found = examples.filter((x) => x.toLowerCase().includes(text.trim().toLowerCase()));
  const shown = open && !busy && (found.length > 0 || !!note);
  const close = () => {
    O(false);
    A(-1);
  };
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || busy) return;
        close();
        C(false);
        // On a phone the open keyboard would cover the answer.
        if (matchMedia("(pointer: coarse)").matches) (document.activeElement as HTMLElement)?.blur();
        ask(text);
      }}
    >
      <div className="askrow">
        <input
          id="question"
          type="text"
          role="combobox"
          aria-label="Question"
          aria-expanded={shown && found.length > 0}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={shown && at >= 0 ? id + at : undefined}
          autoComplete="off"
          maxLength={800}
          value={text}
          placeholder={placeholder}
          onFocus={() => {
            O(true);
            C(false);
          }}
          onBlur={close}
          onChange={(e) => {
            setText(e.target.value);
            O(true);
            A(-1);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" && shown) {
              e.preventDefault();
              close();
            } else if (e.key === "Enter" && shown && found[at]) {
              e.preventDefault();
              close();
              example(found[at]);
            } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
              e.preventDefault();
              O(true);
              A((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + found.length) % found.length);
            }
          }}
        />
        {model && (
          <ModelMenu
            {...model}
            open={choosing}
            toggle={(x) => {
              // Only one list is open at a time.
              if (x) close();
              C(x);
            }}
          />
        )}
        <button type="submit" aria-label="Ask" disabled={busy || !text.trim()}>
          <ArrowUp />
        </button>
      </div>
      {shown && (
        // Taking the pointer here would blur the field and close the list before the click arrives.
        <div className="asklist" onMouseDown={(e) => e.preventDefault()}>
          <div id={id} role="listbox" aria-label="Example questions">
            {found.map((x, i) => (
              <div
                key={x}
                id={id + i}
                role="option"
                aria-selected={i === at}
                onClick={() => {
                  close();
                  example(x);
                }}
              >
                {x}
              </div>
            ))}
          </div>
          {note && <p>{note}</p>}
        </div>
      )}
    </form>
  );
}
export type MenuItem = { text: string; icon: any; run?: () => void; href?: string };
function More({ items }: { items: MenuItem[] }) {
  const look = useLook();
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="more">
      <button type="button" popoverTarget="more">
        More
        <ChevronDown />
      </button>
      <div id="more" popover="auto" ref={box}>
        {items.map(({ text, icon: Icon, run, href }) =>
          href ? (
            <a key={text} href={href} onClick={() => box.current?.hidePopover()}>
              <Icon />
              {text}
            </a>
          ) : (
            <button
              type="button"
              key={text}
              onClick={() => {
                // Hiding first hands focus back to More, which is where a dialog then returns it.
                box.current?.hidePopover();
                run!();
              }}
            >
              <Icon />
              {text}
            </button>
          ),
        )}
        <div className="looks">
          <span>Theme</span>
          <Seg
            label="Theme"
            value={look.theme}
            options={[
              ["dark", "Dark"],
              ["light", "Light"],
            ]}
            onPick={(theme) => setLook({ theme })}
          />
          <span>Spacing</span>
          <Seg
            label="Spacing"
            value={look.density}
            options={[
              ["comfortable", "Comfortable"],
              ["compact", "Compact"],
            ]}
            onPick={(density) => setLook({ density })}
          />
        </div>
      </div>
    </div>
  );
}
/** The bar every page shares. `board` is the tile count, and is absent until the server offers boards. */
export function Frame({
  db,
  datasets,
  view,
  board,
  onView,
  onDataset,
  menu,
  ask,
  children,
}: {
  db: string;
  datasets: string[];
  view: "answer" | "board" | "page";
  board?: number;
  onView: (v: "answer" | "board") => void;
  onDataset: (db: string) => void;
  menu: MenuItem[];
  ask?: AskProps;
  children: ReactNode;
}) {
  const boards = board !== undefined;
  // One tab alone says nothing. Another page still needs its way back.
  const tabs = boards || view === "page";
  return (
    <div className={"app" + (ask ? " asks" : "") + (tabs ? " tabbed" : "")}>
      <header className="top">
        <button type="button" className="brand" onClick={() => onView("answer")}>
          <Mark />
          <span>QueryTide</span>
        </button>
        <Pick
          label="Dataset"
          text={titles[db]}
          value={db}
          options={datasets.map((x) => [x, titles[x]])}
          onPick={onDataset}
        />
        {ask && <Ask {...ask} />}
        {tabs && (
          <nav className="tabs" aria-label="Views">
            <button type="button" aria-pressed={view === "answer"} onClick={() => onView("answer")}>
              <MessageSquareText />
              Answer
            </button>
            {boards && (
              <button type="button" aria-pressed={view === "board"} onClick={() => onView("board")}>
                <LayoutDashboard />
                Board
                {board > 0 && <b>{board}</b>}
              </button>
            )}
          </nav>
        )}
        <More items={menu} />
      </header>
      {children}
    </div>
  );
}
/** The width of an element, for drawings that place their own text. */
export function useWidth(first: number): [(el: HTMLElement | null) => void, number] {
  const [width, W] = useState(first);
  const [el, E] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (el?.clientWidth) W(el.clientWidth);
  }, [el]);
  useEffect(() => {
    if (!el) return;
    const watch = new ResizeObserver(() => el.clientWidth && W(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return [E, width];
}
