import { DataTypes, Model, type Optional } from "sequelize";
import sequelize from "../sequelize.ts";

export interface UserType {
  id: string;
  username: string;
  display_name?: string | null;
  email: string;
  password_hash: string | null;
  google_sub: string | null;
  email_verified_at: Date | null;
  games_played: number;
  games_won: number;
  impostor_wins: number;
  impostor_losses: number;
  innocent_wins: number;
  innocent_losses: number;

  times_impostor: number;
  times_eliminated: number;
}

type UserCreationAttributes = Optional<
  UserType,
  "id" | "games_played" | "games_won" | "times_impostor" | "times_eliminated" | "google_sub" | "email_verified_at" | "impostor_wins" | "impostor_losses" | "innocent_wins" | "innocent_losses"
>;

const User = sequelize.define<Model<UserType, UserCreationAttributes>>(
  "User",
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    username: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    display_name: { type: DataTypes.STRING(60), allowNull: true },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
      validate: { isEmail: true },
    },
    password_hash: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    google_sub: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: true,
    },
    email_verified_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    impostor_wins: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    impostor_losses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    innocent_wins: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    innocent_losses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    games_played: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    games_won: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    times_impostor: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    times_eliminated: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
  },
  {
    tableName: "users",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
  }
);

export default User;

export function hasVerifiedEmail(user: { get(attribute: string): unknown }): boolean {
  return Boolean(user.get("google_sub") || user.get("email_verified_at"));
}

export function findUserByEmail(email: string) {
  return User.findOne({
    where: sequelize.where(sequelize.fn("lower", sequelize.col("email")), email),
    logging: false,
  });
}
