import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyA3lNlz154UvuM1ND8R2LK2a0zH5-5cz5Y",
  authDomain: "zaman-mart-a5189.firebaseapp.com",
  databaseURL: "https://zaman-mart-a5189-default-rtdb.firebaseio.com",
  projectId: "zaman-mart-a5189",
  storageBucket: "zaman-mart-a5189.firebasestorage.app",
  messagingSenderId: "538862418563",
  appId: "1:538862418563:web:b7cbddf24ab6fbe89e39b6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Get a reference to the database service
export const db = getDatabase(app);

// Get a reference to the auth service
export const auth = getAuth(app);