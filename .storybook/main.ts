import type { StorybookConfig } from '@storybook/react-vite'

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs'],
  // Storybook builds with Leaf's own Vite config. It has no page of Leaf's to keep on the device.
  viteFinal: (vite) => ({
    ...vite,
    plugins: vite.plugins?.flat().filter((plugin) => !(plugin && 'name' in plugin && plugin.name === 'kept-page')),
  }),
}

export default config
