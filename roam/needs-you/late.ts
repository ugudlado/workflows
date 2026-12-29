import { useEffect, useState } from "react";

/** Whether `so` has been so for `ms`: a passing state says nothing. */
export function useLate(so: boolean, ms: number): boolean {
	const [late, setLate] = useState(false);
	useEffect(() => {
		if (!so) return;
		const timer = setTimeout(() => setLate(true), ms);
		return () => {
			clearTimeout(timer);
			setLate(false);
		};
	}, [so, ms]);
	return so && late;
}

/** The time now, drawn anew each second while `ticks`. */
export function useNow(ticks: boolean): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!ticks) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, [ticks]);
	return now;
}
