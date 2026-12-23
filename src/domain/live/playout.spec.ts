import { expect, it } from 'vitest';
import { between, createPlayClock, createPlayTrack } from './playout';

it('plays evenly what arrives in bunches', () => {
  const clock = createPlayClock();
  const track = createPlayTrack<number>();
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let arrival = 0;
  const arrivals = Array.from({ length: 400 }, (_, index) => {
    arrival = Math.max(arrival, index * 16 + 30 + random() ** 3 * 60);
    return { time: index * 16, at: arrival };
  });
  const speeds: number[] = [];
  let last = 0;
  for (let now = 0; now < 6000; now += 16.7) {
    // The clocks of two devices have nothing to do with each other.
    while (arrivals[0]?.at <= now) { const { time } = arrivals.shift()!; clock.note(time + 5000, now); track.push(time + 5000, time); }
    const step = track.read(clock.at(now));
    if (!step) continue;
    const position = between(step.from, step.to, step.part);
    if (now > 2500) speeds.push((position - last) / 16.7);
    last = position;
  }
  expect(speeds.filter((speed) => speed > .7 && speed < 1.3).length / speeds.length).toBeGreaterThan(.93);
  expect(Math.min(...speeds)).toBeGreaterThanOrEqual(0);
});

it('starts moving again from where it stopped', () => {
  const track = createPlayTrack<number>();
  track.push(0, 1);
  track.push(1000, 5);
  expect(track.read(900)).toMatchObject({ from: 1, to: 1 });
  expect(track.read(992)).toMatchObject({ from: 1, to: 5, part: .5 });
  expect(track.read(1000)).toMatchObject({ to: 5, done: true });
});
