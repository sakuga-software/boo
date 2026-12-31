import { StyleSheet, View } from 'react-native';
import type { Palette } from '../ui/theme';
import { jobView, type ReportJob } from './jobs';

/** One square for each job, on two rows. The jobs come sorted, so `max` cuts the least urgent ones. */
export function JobCells({
  jobs,
  palette,
  size,
  max = jobs.length,
}: {
  jobs: readonly ReportJob[];
  palette: Palette;
  size: number;
  max?: number;
}) {
  const shown = jobs.slice(0, max);
  const gap = Math.max(2, Math.round(size / 4));
  const columns = Array.from({ length: Math.ceil(shown.length / 2) }, (_, index) =>
    shown.slice(index * 2, index * 2 + 2),
  );
  return (
    <View accessible={false} style={[styles.cells, { gap }]}>
      {columns.map((column, index) => (
        <View key={index} style={{ gap }}>
          {column.map((job, row) => {
            const { tone } = jobView(job.state);
            const color = tone === 'gray' ? palette.pipOff : palette.tones[tone];
            // A job that waits is an empty square: the color alone does not tell the states apart.
            const look =
              job.state === 'waiting' ? { borderWidth: 1.5, borderColor: color } : { backgroundColor: color };
            return (
              <View key={row} style={[{ width: size, height: size, borderRadius: Math.max(2, size / 5) }, look]} />
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ cells: { flexDirection: 'row' } });
