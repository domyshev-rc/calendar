import React from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material';
import { store, persistor } from './store';
import App from './App';
import './styles.css';

const theme = createTheme({
  palette: { primary: { main: '#dc593f' }, background: { default: '#f6f7f9', paper: '#ffffff' }, text: { primary: '#242a33', secondary: '#737b87' } },
  typography: { fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', button: { textTransform: 'none', fontWeight: 600 } },
  shape: { borderRadius: 12 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiIconButton: { defaultProps: { size: 'small' } },
    MuiDialog: { styleOverrides: { paper: { overscrollBehavior: 'none' } } },
    MuiTooltip: {
      defaultProps: { arrow: true },
      styleOverrides: {
        tooltip: ({ theme }) => ({
          backgroundColor: theme.palette.background.paper,
          color: theme.palette.text.primary,
          border: `1px solid ${theme.palette.divider}`,
          boxShadow: theme.shadows[3],
          fontSize: 12,
          lineHeight: 1.4,
        }),
        arrow: ({ theme }) => ({
          color: theme.palette.background.paper,
          '&::before': { border: `1px solid ${theme.palette.divider}` },
        }),
      },
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Provider store={store}><PersistGate loading={null} persistor={persistor}><ThemeProvider theme={theme}><CssBaseline/><App/></ThemeProvider></PersistGate></Provider></React.StrictMode>,
);
