import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HomeSensorsSettings } from './HomeSensorsSettings';

const { useHomeSensorCatalog } = vi.hoisted(() => ({ useHomeSensorCatalog: vi.fn() }));

vi.mock('../api/home-sensor-catalog', () => ({ useHomeSensorCatalog }));

describe('Home sensors settings', () => {
  beforeEach(() => {
    useHomeSensorCatalog.mockReturnValue({
    ready: true,
    entities: [
      { entity_id: 'sensor.kitchen_temp', friendly_name: 'Kitchen', domain: 'sensor', device_class: 'temperature', unit: '°F' },
      { entity_id: 'camera.porch', friendly_name: 'Porch camera', domain: 'camera', device_class: null, unit: null },
      { entity_id: 'binary_sensor.garage_door', friendly_name: 'Garage', domain: 'binary_sensor', device_class: 'garage', unit: null },
    ],
    });
  });

  it('starts off and lists only entities the connection returned', async () => {
    const onChange = vi.fn();
    render(<HomeSensorsSettings enabled={false} sensors={[]} onChange={onChange} />);

    expect(screen.getByRole('checkbox', { name: 'Home sensors card' })).not.toBeChecked();
    expect(screen.getByText('Kitchen')).toBeInTheDocument();
    expect(screen.getByText('Garage')).toBeInTheDocument();
    expect(screen.queryByText('Porch camera')).not.toBeInTheDocument();
    expect(screen.queryByText('camera.porch')).not.toBeInTheDocument();
    expect(screen.queryByText('weather.home')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Kitchen' }));
    expect(onChange).toHaveBeenCalledWith({
      homeSensors: [{ entityId: 'sensor.kitchen_temp', name: '', icon: '' }],
    });
  });

  it('searches within the returned entities', async () => {
    render(<HomeSensorsSettings enabled={false} sensors={[]} onChange={() => {}} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search entities' }), 'garage');
    expect(screen.getByText('Garage')).toBeInTheDocument();
    expect(screen.queryByText('Kitchen')).not.toBeInTheDocument();
    expect(screen.queryByText('Porch camera')).not.toBeInTheDocument();
  });

  it('paginates a large catalog and resets to the first page when searching', async () => {
    useHomeSensorCatalog.mockReturnValue({
      ready: true,
      entities: Array.from({ length: 600 }, (_, i) => ({
        entity_id: `sensor.item_${String(i).padStart(3, '0')}`,
        friendly_name: `Item ${String(i).padStart(3, '0')}`,
      })),
    });
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<HomeSensorsSettings enabled={false} sensors={[]} onChange={onChange} />);

    expect(screen.getAllByRole('checkbox')).toHaveLength(11);
    expect(screen.getByText('1 / 60')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toHaveClass('settings-btn');
    expect(screen.getByRole('button', { name: 'Next' })).toHaveClass('settings-btn');
    expect(screen.getByText('1 / 60')).toHaveClass('settings-row-sublabel');
    expect(screen.getByText('1 / 60').parentElement).toHaveStyle({ justifyContent: 'flex-end' });
    expect(screen.queryByText('Item 010')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('2 / 60')).toBeInTheDocument();
    expect(screen.getByText('Item 010')).toBeInTheDocument();
    expect(screen.queryByText('Item 000')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Item 000')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search entities' }), 'item_599');
    expect(screen.getByText('Item 599')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Item 599' }));
    expect(onChange).toHaveBeenCalledWith({
      homeSensors: [{ entityId: 'sensor.item_599', name: '', icon: '' }],
    });
  });

  it('includes saved entities absent from the catalog in the page limit', async () => {
    const sensors = Array.from({ length: 21 }, (_, i) => ({
      entityId: `sensor.missing_${i}`, name: `Missing ${i}`, icon: '',
    }));
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<HomeSensorsSettings enabled={true} sensors={sensors} onChange={onChange} />);

    expect(screen.getAllByRole('checkbox')).toHaveLength(11);
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Missing 20')).toBeInTheDocument();
    expect(screen.getByText('Kitchen')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Missing 20' }));
    expect(onChange).toHaveBeenCalledWith({ homeSensors: sensors.slice(0, 20) });

    await user.type(screen.getByRole('searchbox', { name: 'Search entities' }), 'kitchen');
    expect(screen.getByText('Kitchen')).toBeInTheDocument();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
  });

  it('keeps selected entity fields editable and clamps the page when results shrink', async () => {
    const sensors = Array.from({ length: 10 }, (_, i) => ({
      entityId: `sensor.missing_${i}`, name: `Missing ${i}`, icon: '',
    }));
    const kitchen = { entityId: 'sensor.kitchen_temp', name: '', icon: '' };
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<HomeSensorsSettings enabled sensors={[...sensors, kitchen]} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByRole('textbox', { name: 'Name (optional)' }), 'K');
    expect(onChange).toHaveBeenCalledWith({ homeSensors: [...sensors, { ...kitchen, name: 'K' }] });
    rerender(<HomeSensorsSettings enabled sensors={[]} onChange={onChange} />);
    expect(screen.getByText('Kitchen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
  });
});
