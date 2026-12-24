import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../i18n';
import { photoWeatherText } from '../types/weather-icons';
import { PhotoFrame } from './PhotoFrame';

vi.mock('../api/photos', () => ({
  getPhotos: async () => [{ url: '/photos/one.jpg', caption: 'One', source: 'local' }],
}));

const weather = { temperature: 33.8, temperatureUnit: '°F', condition: 'partlycloudy', forecast: [] };
const { t } = createI18n('en-US');

describe('photo weather', () => {
  it('shows the current reading only with the clock and hides it with the controls', async () => {
    const weatherText = photoWeatherText(weather, t);
    const { rerender } = render(<PhotoFrame weatherText={weatherText} />);
    await screen.findByRole('img', { name: 'One' });
    expect(screen.queryByText(/Partly cloudy/)).not.toBeInTheDocument();

    rerender(<PhotoFrame showWeather weatherText={weatherText} />);
    expect(screen.getByText('⛅ 34°F · Partly cloudy')).toBeInTheDocument();
    const photo = screen.getByRole('img', { name: 'One' });
    fireEvent.click(photo);
    expect(screen.queryByText(/Partly cloudy/)).not.toBeInTheDocument();
    fireEvent.click(photo);
    expect(screen.getByText(/Partly cloudy/)).toBeInTheDocument();
    rerender(<PhotoFrame showWeather showClock={false} weatherText={weatherText} />);
    expect(screen.queryByText(/Partly cloudy/)).not.toBeInTheDocument();
  });

  it('keeps zero Celsius and translates the condition', () => {
    const rain = { ...weather, temperature: 0, temperatureUnit: '°C', condition: 'rainy' };
    expect(photoWeatherText(rain, createI18n('fr').t)).toBe('🌦️ 0°C · Pluvieux');
  });

  it('omits absent or invalid readings', () => {
    expect(photoWeatherText(null, t)).toBeUndefined();
    expect(photoWeatherText({ ...weather, temperature: NaN }, t)).toBeUndefined();
    for (const condition of ['', 'unknown', 'unavailable']) {
      expect(photoWeatherText({ ...weather, condition }, t)).toBeUndefined();
    }
  });
});
