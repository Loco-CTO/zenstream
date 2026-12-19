import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Dropdown } from "@/components/ui/dropdown";

const options = [
	{ value: "title", label: "Title" },
	{ value: "disabled", label: "Unavailable", disabled: true },
	{ value: "date", label: "Date added" },
];

function setup() {
	const onChange = vi.fn();
	const view = render(
		<main>
			<button type="button">Previous control</button>
			<Dropdown
				aria-label="Sort by"
				options={options}
				value="title"
				onChange={onChange}
			/>
			<button type="button">Next control</button>
		</main>,
	);
	const trigger = screen.getByRole("combobox", { name: "Sort by" });
	return { trigger, onChange, ...view };
}

describe("Dropdown focus", () => {
	it.each(["Next control", "Previous control"])(
		"dismisses without choosing when native focus moves to %s",
		(name) => {
			const { trigger, onChange } = setup();
			act(() => trigger.focus());
			fireEvent.keyDown(trigger, { key: "Enter" });
			fireEvent.keyDown(trigger, { key: "ArrowDown" });
			expect(screen.getByRole("listbox")).toBeVisible();

			const adjacent = screen.getByRole("button", { name });
			act(() => adjacent.focus());

			expect(adjacent).toHaveFocus();
			expect(trigger).toHaveAttribute("aria-expanded", "false");
			expect(trigger).not.toHaveAttribute("aria-activedescendant");
			expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
			expect(onChange).not.toHaveBeenCalled();
		},
	);

	it("does not leave portaled options in the normal Tab order", () => {
		const { trigger } = setup();
		fireEvent.click(trigger);
		expect(trigger).toHaveFocus();
		for (const option of screen.getAllByRole("option")) {
			expect(option).toHaveAttribute("tabindex", "-1");
		}
	});

	it("keeps the selection keyboard interaction and Escape focus", () => {
		const { trigger, onChange } = setup();
		act(() => trigger.focus());
		fireEvent.keyDown(trigger, { key: "ArrowDown" });
		fireEvent.keyDown(trigger, { key: "ArrowDown" });
		const date = screen.getByRole("option", { name: "Date added" });
		expect(trigger).toHaveAttribute("aria-activedescendant", date.id);
		fireEvent.keyDown(trigger, { key: "Escape" });

		expect(trigger).toHaveFocus();
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
		expect(onChange).not.toHaveBeenCalled();

		fireEvent.keyDown(trigger, { key: "Enter" });
		fireEvent.keyDown(trigger, { key: "ArrowUp" });
		fireEvent.keyDown(trigger, { key: "Enter" });

		expect(onChange).toHaveBeenCalledExactlyOnceWith("date");
		expect(trigger).toHaveFocus();
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
	});

	it("preserves pointer selection and internal focus in the fullscreen portal", () => {
		const { container, trigger, onChange } = setup();
		const fullscreen = container.querySelector("main")!;
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			value: fullscreen,
		});
		try {
			fireEvent(document, new Event("fullscreenchange"));
			fireEvent.click(trigger);
			const listbox = screen.getByRole("listbox");
			const date = screen.getByRole("option", { name: "Date added" });
			expect(fullscreen).toContainElement(listbox);
			expect(fireEvent.mouseDown(date)).toBe(false);
			act(() => date.focus());
			expect(listbox).toBeVisible();
			fireEvent.click(date);
			expect(trigger).toHaveFocus();
			expect(onChange).toHaveBeenCalledExactlyOnceWith("date");

			fireEvent.click(trigger);
			const focusedOption = screen.getByRole("option", { name: "Date added" });
			act(() => focusedOption.focus());
			fireEvent.keyDown(focusedOption, { key: "Escape" });
			expect(trigger).toHaveFocus();
			expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

			fireEvent.click(trigger);
			fireEvent.pointerDown(screen.getByRole("button", { name: "Next control" }));
			expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
		} finally {
			Reflect.deleteProperty(document, "fullscreenElement");
			fireEvent(document, new Event("fullscreenchange"));
		}
	});
});
