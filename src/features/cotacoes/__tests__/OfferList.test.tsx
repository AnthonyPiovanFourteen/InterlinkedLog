import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OfferList, type Offer } from "../OfferList";

const offers: Offer[] = [
  {
    carrier_id: "a",
    carrier_name: "Braspress",
    deadline: 2,
    freight_value: 85.5,
    fees: 216.4,
    final_value: 301.9,
    fees_breakdown: [],
  },
  {
    carrier_id: "b",
    carrier_name: "Jadlog",
    deadline: 3,
    freight_value: 90,
    fees: 220,
    final_value: 310,
    fees_breakdown: [],
  },
];

const confirmButton = () => screen.queryByRole("button", { name: /Confirmar contratação/ });

describe("OfferList", () => {
  it("fecha o Confirmar depois que a cotação é contratada", async () => {
    const onContract = vi.fn();
    const { rerender } = render(<OfferList offers={offers} contractable onContract={onContract} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Contratar" })[0]);
    fireEvent.click(confirmButton()!);
    expect(onContract).toHaveBeenCalledWith("a");

    rerender(
      <OfferList
        offers={offers}
        contractable={false}
        contractedCarrierId="a"
        onContract={onContract}
      />,
    );
    await waitFor(() => expect(confirmButton()).toBeNull());
    expect(screen.queryByRole("button", { name: "Contratar" })).toBeNull();
  });

  it("não oferece contratar cotação que não aceita contratação", () => {
    render(<OfferList offers={offers} contractable={false} onContract={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Contratar" })).toBeNull();
  });
});
