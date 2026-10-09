import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { endpoints } from '../services';
import { createPush } from './push';

export const push = createPush({ Notifications, endpoints, secureStore: SecureStore });
