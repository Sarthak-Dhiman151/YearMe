// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? false : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

describe("YearMe dashboard", () => {
  it("renders a full 100-cell heatmap with only supported years interactive", () => {
    render(<App />);
    const grid = screen.getByRole("grid", { name: /2000 to 2026/i });
    expect(within(grid).getAllByRole("gridcell")).toHaveLength(27);
    expect(grid.querySelectorAll(".year-tile, .year-grid-blank")).toHaveLength(
      100,
    );
    expect(grid.querySelectorAll(".year-tile")).toHaveLength(27);
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
  });

  it("shows the no-fabricated-data headline and a clear unavailable voting notice", () => {
    render(<App />);
    expect(screen.getByText("Which year was Peak?")).toBeInTheDocument();
    expect(
      screen.getByText(/Preview only · connect the community service/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "5 of 5, Peak" }));
    expect(
      screen.getByText(/Supabase and Turnstile are needed/),
    ).toBeInTheDocument();
  });

  it("opens the accessible year details panel from a tile", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("gridcell", { name: /2000, 0 votes/ }));
    expect(
      screen.getByRole("dialog", { name: /2000 year details/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2000" })).toBeInTheDocument();
  });

  it("opens Explore tabs and closes on Escape", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Explore/ }));
    expect(
      screen.getByRole("dialog", { name: /Explore the years/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "About" }));
    expect(
      screen.getByText(/A yearbook written by the people/),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: /Explore the years/i }),
    ).not.toBeInTheDocument();
  });

  it("switches the selectable year range without making future years clickable", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "1900–1999" }));
    const grid = screen.getByRole("grid", { name: /1900 to 1999/i });
    expect(grid.querySelectorAll(".year-tile")).toHaveLength(100);
    expect(
      screen.getByRole("gridcell", { name: /1900, 0 votes/ }),
    ).toBeInTheDocument();
  });
});
