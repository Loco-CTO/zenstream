import { fireEvent, render, screen, within } from "@testing-library/react";
import { Dropdown } from "@/components/ui/dropdown";

const options = [
	{ value: "one", label: "First option" },
	{ value: "two", label: "Second option" },
];

describe("Dropdown", () => {
	it("opens, selects an option, and returns focus to the trigger", () => {
		const onChange = vi.fn();
		render(
			<Dropdown
				aria-label="Example"
				value="one"
				options={options}
				onChange={onChange}
			/>,
		);

		const trigger = screen.getByRole("combobox", { name: "Example" });
		expect(trigger).toHaveClass("bg-[var(--c-glass)]", "backdrop-blur-xl");

		fireEvent.click(trigger);
		expect(trigger).toHaveAttribute("aria-expanded", "true");
		expect(screen.getByRole("listbox", { name: "Example" })).toHaveClass(
			"bg-black/25",
			"backdrop-blur-xl",
		);

		fireEvent.click(screen.getByRole("option", { name: "Second option" }));

		expect(onChange).toHaveBeenCalledWith("two");
		expect(trigger).toHaveAttribute("aria-expanded", "false");
		expect(trigger).toHaveFocus();
	});

	it("supports keyboard navigation and Escape", () => {
		const onChange = vi.fn();
		render(
			<Dropdown
				aria-label="Example"
				value="one"
				options={options}
				onChange={onChange}
			/>,
		);
		const trigger = screen.getByRole("combobox", { name: "Example" });

		fireEvent.keyDown(trigger, { key: "ArrowDown" });
		fireEvent.keyDown(trigger, { key: "ArrowDown" });
		fireEvent.keyDown(trigger, { key: "Enter" });
		expect(onChange).toHaveBeenCalledWith("two");

		fireEvent.click(trigger);
		fireEvent.keyDown(trigger, { key: "Escape" });
		expect(trigger).toHaveAttribute("aria-expanded", "false");
	});

	it("positions and dismisses the menu in the trigger's window", () => {
		const iframe = document.body.appendChild(document.createElement("iframe"));
		const target = iframe.contentDocument!.body;
		const container = target.appendChild(
			iframe.contentDocument!.createElement("div"),
		);
		const view = render(
			<Dropdown
				aria-label="Subtitles"
				value="one"
				options={options}
				onChange={vi.fn()}
				portalTarget={target}
			/>,
			{ container, baseElement: target },
		);
		try {
			const scope = within(target);
			const trigger = scope.getByRole("combobox", { name: "Subtitles" });
			fireEvent.click(trigger);
			const panel = scope.getByRole("listbox", { name: "Subtitles" });
			expect(panel.parentElement).toBe(target);
			expect(panel.style.width).toBe("144px");
			fireEvent.pointerDown(target);
			expect(trigger).toHaveAttribute("aria-expanded", "false");
		} finally {
			view.unmount();
			iframe.remove();
		}
	});

	it("renders an optional leading icon in an option", () => {
		render(
			<Dropdown
				aria-label="Example"
				value="one"
				options={[
					{
						value: "one",
						label: "First option",
						leadingIcon: <span data-testid="leading-icon" />,
					},
				]}
				onChange={vi.fn()}
			/>,
		);

		fireEvent.click(screen.getByRole("combobox", { name: "Example" }));
		expect(screen.getByTestId("leading-icon")).toBeInTheDocument();
	});
});
