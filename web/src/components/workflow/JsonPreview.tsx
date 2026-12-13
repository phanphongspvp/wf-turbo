import { Drawer } from 'antd';

interface Props {
  open: boolean;
  json: string;
  onClose: () => void;
}

export function JsonPreview({ open, json, onClose }: Props) {
  return (
    <Drawer title="JSON gửi lên server" open={open} onClose={onClose} width={640}>
      <pre>{json}</pre>
    </Drawer>
  );
}
