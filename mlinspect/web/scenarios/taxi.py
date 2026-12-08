"""Predicting whether a taxi trip is tipped (NYC yellow taxi trips, January 2021)"""
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

taxi = pd.read_csv("yellow_tripdata_202101_head.csv", na_values='?')
taxi = taxi[(taxi['passenger_count'] >= 1)]
taxi['tipped'] = taxi['tip_amount'] > 0

train_data, test_data = train_test_split(taxi)
train_labels = train_data['tipped']
test_labels = test_data['tipped']

featurisation = ColumnTransformer(transformers=[
    ("categorical", OneHotEncoder(handle_unknown='ignore'), ['VendorID', 'RatecodeID']),
    ("numeric", StandardScaler(), ['trip_distance', 'fare_amount'])
])
pipeline = Pipeline([
    ('features', featurisation),
    ('classifier', LogisticRegression())
])
pipeline.fit(train_data, train_labels)
print(pipeline.score(test_data, test_labels))
