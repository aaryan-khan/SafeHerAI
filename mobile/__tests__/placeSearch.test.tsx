import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ApiError } from '@/api/client';
import { cleanQuery, isSearchable, type Place } from '@/api/places';
import { useAuth } from '@/auth/AuthContext';
import { PlaceSearch, searchErrorMessage } from '@/map/PlaceSearch';

jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));

const STATION: Place = { name: 'Andheri Station (W)', detail: 'Andheri West, Mumbai, Maharashtra', latitude: 19.1197, longitude: 72.8461, kind: 'bus_stop' };
const ROAD: Place = { name: 'Andheri Station Road', detail: 'Mumbai, Maharashtra', latitude: 19.1205, longitude: 72.848, kind: 'secondary' };
const ANSWER = { places: [STATION, ROAD], attribution: 'Search by HeiGIT (Photon) · Map data © OpenStreetMap contributors' };
const NEAR = { latitude: 19.07, longitude: 72.87 };

function withServer(searchPlaces: jest.Mock) {
  (useAuth as jest.Mock).mockReturnValue({ searchPlaces });
  return searchPlaces;
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function type(text: string) {
  await fireEvent.changeText(screen.getByTestId('place-search-input'), text);
}

describe('cleanQuery and isSearchable', () => {
  it('tidies spaces and needs 3 letters or digits', () => {
    expect(cleanQuery('  andheri   station ')).toBe('andheri station');
    expect(isSearchable('ab')).toBe(false);
    expect(isSearchable('  a   b  ')).toBe(false);
    expect(isSearchable('a b c')).toBe(true);
    expect(isSearchable('MG road')).toBe(true);
  });
});

describe('searchErrorMessage', () => {
  it('always tells people they can still move the map by hand', () => {
    expect(searchErrorMessage(new ApiError('network'))).toMatch(/move the map by hand/);
    expect(searchErrorMessage(new ApiError('timeout'))).toMatch(/move the map by hand/);
    expect(searchErrorMessage(new ApiError('http', 503))).toMatch(/move the map by hand/);
    expect(searchErrorMessage(new ApiError('http', 500))).toMatch(/move the map by hand/);
  });
  it("uses the server's words for busy and too-many-searches", () => {
    expect(searchErrorMessage(new ApiError('http', 429, 'Too many searches', 'Please wait a few minutes.'))).toBe('Please wait a few minutes.');
    expect(searchErrorMessage(new ApiError('http', 503, 'Search busy', 'Try again in a minute.'))).toBe('Try again in a minute.');
  });
});

describe('PlaceSearch', () => {
  it('searches once typing pauses, near the map, and shows places with the credit line', async () => {
    const searchPlaces = withServer(jest.fn().mockResolvedValue(ANSWER));
    const getNear = jest.fn().mockResolvedValue(NEAR);
    await render(<PlaceSearch getNear={getNear} onPick={jest.fn()} />);

    await type('andh');
    await wait(300);
    await type('  andheri   station ');
    await wait(300);
    expect(searchPlaces).not.toHaveBeenCalled(); // still typing
    await wait(600);

    expect(searchPlaces).toHaveBeenCalledTimes(1);
    expect(searchPlaces).toHaveBeenCalledWith({ query: 'andheri station', near: NEAR });
    expect(screen.getByRole('button', { name: 'Andheri Station (W), Andheri West, Mumbai, Maharashtra' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Andheri Station Road, Mumbai, Maharashtra' })).toBeOnTheScreen();
    expect(screen.getByText(/Search by HeiGIT \(Photon\)/)).toBeOnTheScreen();
  });

  it('does not search fewer than 3 letters', async () => {
    const searchPlaces = withServer(jest.fn().mockResolvedValue(ANSWER));
    await render(<PlaceSearch getNear={async () => NEAR} onPick={jest.fn()} />);
    await type('a b');
    await wait(900);
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it('searches without a point when the map has none', async () => {
    const searchPlaces = withServer(jest.fn().mockResolvedValue(ANSWER));
    await render(<PlaceSearch getNear={async () => null} onPick={jest.fn()} />);
    await type('Connaught Place');
    await wait(900);
    expect(searchPlaces).toHaveBeenCalledWith({ query: 'Connaught Place' });
  });

  it('hands the tapped place to the screen, puts its name in the box and does not search again', async () => {
    const searchPlaces = withServer(jest.fn().mockResolvedValue(ANSWER));
    const onPick = jest.fn();
    await render(<PlaceSearch getNear={async () => NEAR} onPick={onPick} />);
    await type('andheri station');
    await wait(900);

    await fireEvent.press(screen.getByRole('button', { name: /^Andheri Station Road/ }));

    expect(onPick).toHaveBeenCalledWith(ROAD);
    expect(screen.getByTestId('place-search-input').props.value).toBe('Andheri Station Road');
    expect(screen.queryByRole('button', { name: /^Andheri Station \(W\)/ })).toBeNull();
    await wait(900);
    expect(searchPlaces).toHaveBeenCalledTimes(1);
  });

  it('ignores an older answer that arrives after a newer search', async () => {
    let answerFirst: (value: unknown) => void = () => {};
    const searchPlaces = withServer(
      jest
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
        .mockResolvedValueOnce({ places: [ROAD], attribution: 'credit' }),
    );
    await render(<PlaceSearch getNear={async () => NEAR} onPick={jest.fn()} />);
    await type('andheri');
    await wait(900);
    await type('andheri station road');
    await wait(900);
    await act(async () => answerFirst({ places: [STATION], attribution: 'credit' }));

    expect(searchPlaces).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /^Andheri Station Road/ })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Andheri Station \(W\)/ })).toBeNull();
  });

  it('says when nothing was found', async () => {
    withServer(jest.fn().mockResolvedValue({ places: [], attribution: 'credit' }));
    await render(<PlaceSearch getNear={async () => NEAR} onPick={jest.fn()} />);
    await type('zzzqqq');
    await wait(900);
    expect(screen.getByText(/No places found in India/)).toBeOnTheScreen();
  });

  it('explains a failed search and points to moving the map by hand', async () => {
    withServer(jest.fn().mockRejectedValue(new ApiError('http', 503, 'Search unavailable', "Place search isn't working right now. You can still move the map by hand.")));
    await render(<PlaceSearch getNear={async () => NEAR} onPick={jest.fn()} />);
    await type('andheri');
    await wait(900);
    expect(screen.getByTestId('place-search-message')).toHaveTextContent("Place search isn't working right now. You can still move the map by hand.");
  });

  it('clears the box and the results', async () => {
    withServer(jest.fn().mockResolvedValue(ANSWER));
    await render(<PlaceSearch getNear={async () => NEAR} onPick={jest.fn()} />);
    await type('andheri');
    await wait(900);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByTestId('place-search-input').props.value).toBe('');
    expect(screen.queryByRole('button', { name: /^Andheri Station/ })).toBeNull();
  });
});
