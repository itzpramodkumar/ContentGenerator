import NextAuth, { CredentialsSignin } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import dbConnect from "@/lib/db";
import User from "@/models/User";

class CustomAuthError extends CredentialsSignin {
  code: string;

  constructor(message: string) {
    super(message);
    this.code = message;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.NEXTAUTH_SECRET,

  pages: {
    signIn: "/login",
  },

  session: {
    strategy: "jwt",
  },

  providers: [
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),

    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },

      async authorize(credentials) {
        const email = String(credentials?.email || "").toLowerCase().trim();
        const password = String(credentials?.password || "");

        if (!email || !password) {
          throw new CustomAuthError("Enter email and password");
        }

        await dbConnect();

        const user = await User.findOne({ email }).select("+password");

        if (!user) {
          throw new CustomAuthError("User not found");
        }

        if (!user.password) {
          throw new CustomAuthError("Use Google login");
        }

        const isPasswordCorrect = await bcrypt.compare(password, user.password);

        if (!isPasswordCorrect) {
          throw new CustomAuthError("Wrong password");
        }

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          image: user.image || null,
        };
      },
    }),
  ],

  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "google") {
        await dbConnect();

        const email = user.email?.toLowerCase().trim();

        if (!email) return false;

        const existingUser = await User.findOne({ email });

        if (!existingUser) {
          await User.create({
            name: user.name || "Google User",
            email,
            image: user.image || null,
            password: null,
            emailVerified: true,
            plan: "free",
            usageCount: 0,
            usageResetDate: new Date(),
          });
        }
      }

      return true;
    },

    async jwt({ token, user }) {
      if (user?.email) {
        await dbConnect();

        const dbUser = await User.findOne({
          email: user.email.toLowerCase().trim(),
        });

        if (dbUser) {
          token.id = dbUser._id.toString();
          token.plan = dbUser.plan || "free";
          token.usageCount = dbUser.usageCount || 0;
        }
      }

      return token;
    },

//     async session({ session, token }) {
//       if (session.user) {
//         const sessionUser = session.user as any;

//         sessionUser.id = token.id;
//         sessionUser.plan = token.plan;
//         sessionUser.usageCount = token.usageCount;
//       }

//       return session;
//     },
//   },
// });
async session({ session, token }) {
  if (session.user) {
    const sessionUser = session.user as {
      id?: string;
      plan?: string;
      usageCount?: number;
    };

    sessionUser.id = token.id as string;
    sessionUser.plan = token.plan as string;
    sessionUser.usageCount = token.usageCount as number;
  }

  return session;
}
